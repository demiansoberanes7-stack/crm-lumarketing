import { providerFetch } from "@/server/providers/fetch";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { z } from "zod";
import { getEnv } from "@/lib/env";
import { mergeScan, type SecurityCheck, type SecurityFinding, type SecurityOverview, type SecurityState, type Severity } from "@/lib/security-report";
import { getBackupOverview } from "@/server/backups/service";
import { mediaRootDir } from "@/server/media-path";
import dependencies from "./dependencies.json";

/**
 * Revisión de vulnerabilidades con OSV.dev, la base abierta y gratuita de Google
 * que reúne los avisos de GitHub, npm y otros. Solo se envían nombres y versiones
 * de librerías, que ya son públicos: nada del negocio ni de sus clientes.
 *
 * El historial vive en un archivo privado del negocio principal, sin migración.
 */
const TIMEOUT_MS = 20_000;
const MAX_DETAILS = 200;
const ORGANIZATION = /^[A-Za-z0-9][\w-]{0,63}$/;
const EMPTY: SecurityState = { scans: [], findings: [] };

export class SecurityScanError extends Error {}

const batchSchema = z.object({ results: z.array(z.object({ vulns: z.array(z.object({ id: z.string().regex(/^[\w.-]{1,80}$/) })).optional() }).nullable()) });
const detailSchema = z.object({
  id: z.string(),
  summary: z.string().optional(),
  details: z.string().optional(),
  database_specific: z.object({ severity: z.string().optional() }).loose().optional(),
  affected: z.array(z.object({
    package: z.object({ name: z.string(), ecosystem: z.string() }).loose().optional(),
    ranges: z.array(z.object({ events: z.array(z.record(z.string(), z.unknown())) }).loose()).optional(),
  }).loose()).optional(),
}).loose();

async function osv<T>(path: string, schema: z.ZodType<T>, body?: unknown): Promise<T> {
  const response = await providerFetch("osv", `${getEnv().OSV_BASE_URL}${path}`, {
    method: body ? "POST" : "GET",
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    cache: "no-store",
  }).catch(() => null);
  if (!response?.ok) throw new SecurityScanError("La base de vulnerabilidades (osv.dev) no respondió. Lo anterior se conserva; inténtalo más tarde.");
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new SecurityScanError("La base de vulnerabilidades contestó algo que no se entiende. Lo anterior se conserva.");
  return parsed.data;
}

const SEVERITY: Record<string, Severity> = { CRITICAL: "critica", HIGH: "alta", MODERATE: "media", MEDIUM: "media", LOW: "baja" };
const numbers = (version: string) => version.split(/[.+-]/).slice(0, 3).map((part) => Number(part) || 0);
function isAfter(a: string, b: string): boolean {
  const [x, y] = [numbers(a), numbers(b)];
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i]! > y[i]!;
  return false;
}

function fixedVersion(detail: z.infer<typeof detailSchema>, name: string, version: string): string | null {
  const fixes = (detail.affected ?? [])
    .filter((item) => item.package?.name === name && item.package.ecosystem === "npm")
    .flatMap((item) => item.ranges ?? []).flatMap((range) => range.events)
    .flatMap((event) => (typeof event.fixed === "string" && isAfter(event.fixed, version) ? [event.fixed] : []));
  return fixes.sort((a, b) => (isAfter(a, b) ? 1 : -1))[0] ?? null;
}

async function findVulnerabilities(): Promise<Omit<SecurityFinding, "firstSeen" | "resolvedAt">[]> {
  const packages = dependencies.map((entry) => ({ name: entry.slice(0, entry.lastIndexOf("@")), version: entry.slice(entry.lastIndexOf("@") + 1) }));
  const { results } = await osv("/v1/querybatch", batchSchema, {
    queries: packages.map(({ name, version }) => ({ package: { name, ecosystem: "npm" }, version })),
  });
  // Una lista incompleta daría por resuelto lo que sigue abierto.
  if (results.length !== packages.length) throw new SecurityScanError("La base de vulnerabilidades contestó incompleto. Lo anterior se conserva.");
  const hits = results.flatMap((result, index) => (result?.vulns ?? []).map((vuln) => ({ id: vuln.id, ...packages[index]! })));
  const ids = [...new Set(hits.map((hit) => hit.id))].slice(0, MAX_DETAILS);
  const details = new Map<string, z.infer<typeof detailSchema>>();
  for (let at = 0; at < ids.length; at += 8) {
    await Promise.all(ids.slice(at, at + 8).map(async (id) => details.set(id, await osv(`/v1/vulns/${encodeURIComponent(id)}`, detailSchema))));
  }
  return hits.map(({ id, name, version }) => {
    const detail = details.get(id);
    return {
      id, package: name, version,
      // Sin calificación publicada se trata como media: nunca se esconde como baja.
      severity: SEVERITY[detail?.database_specific?.severity?.toUpperCase() ?? ""] ?? "media",
      summary: (detail?.summary || detail?.details || "Sin descripción publicada.").slice(0, 300),
      fixedIn: detail ? fixedVersion(detail, name, version) : null,
      url: `https://osv.dev/vulnerability/${encodeURIComponent(id)}`,
    };
  });
}

function file(organizationId: string): { dir: string; path: string } {
  if (!ORGANIZATION.test(organizationId)) throw new Error("Negocio inválido");
  const dir = resolve(mediaRootDir(), organizationId, "seguridad");
  return { dir, path: resolve(dir, "historial.json") };
}

async function readState(organizationId: string): Promise<SecurityState> {
  try {
    const stored = JSON.parse(await readFile(file(organizationId).path, "utf8")) as Partial<SecurityState>;
    return { scans: stored.scans ?? [], findings: stored.findings ?? [] };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return EMPTY;
    throw error;
  }
}

async function checks(): Promise<SecurityCheck[]> {
  const env = getEnv();
  const backups = await getBackupOverview().catch(() => null);
  const last = backups?.runs.find((run) => run.status === "verified" || run.status === "restore_tested")?.verifiedAt ?? null;
  const recent = last !== null && Date.now() - Date.parse(last) < 48 * 3_600_000;
  const secure = env.APP_BASE_URL.startsWith("https://");
  return [
    {
      key: "respaldo", ok: recent, title: "Respaldo externo reciente",
      detail: recent ? "Hay un respaldo comprobado de las últimas 48 horas." : "No hay un respaldo comprobado de las últimas 48 horas. Si la base se pierde, no habría de dónde recuperarla.",
      steps: ["Entra a Ajustes → Roles y permisos → Panel de rendimiento → Respaldos externos.", "Conecta Google Drive y pulsa «Respaldar ahora».", "Comprueba que diga «verificado»."],
    },
    {
      key: "https", ok: secure, title: "Conexión cifrada (HTTPS)",
      detail: secure ? "La dirección del CRM usa HTTPS." : "La dirección configurada no usa HTTPS: las contraseñas viajarían sin cifrar.",
      steps: ["En Hostinger, cambia APP_BASE_URL a la dirección que empieza con https://.", "Vuelve a publicar."],
    },
    {
      key: "registro", ok: env.ALLOW_SIGNUP !== "true", title: "Registro público cerrado",
      detail: env.ALLOW_SIGNUP === "true" ? "Cualquier persona puede crear una cuenta y su propio negocio en esta instancia." : "Nadie puede crear una cuenta sin invitación.",
      steps: ["Si no vendes el registro abierto, quita ALLOW_SIGNUP en Hostinger y vuelve a publicar."],
    },
    {
      key: "secreto", ok: env.BETTER_AUTH_SECRET.length >= 32, title: "Clave de sesiones fuerte",
      detail: env.BETTER_AUTH_SECRET.length >= 32 ? "La clave que firma las sesiones tiene un largo seguro." : "La clave que firma las sesiones es corta.",
      steps: ["Genera una nueva de 32 caracteres o más y ponla en BETTER_AUTH_SECRET en Hostinger.", "Todo el equipo tendrá que volver a entrar. No toques ENCRYPTION_KEY."],
    },
    {
      key: "simulador", ok: env.WA_MOCK_ENABLED !== "true", title: "Simuladores apagados",
      detail: env.WA_MOCK_ENABLED === "true" ? "El simulador de WhatsApp está encendido en esta instalación." : "No hay simuladores de prueba encendidos.",
      steps: ["Quita WA_MOCK_ENABLED en Hostinger y vuelve a publicar."],
    },
    {
      key: "correo", ok: Boolean(env.AUTH_SMTP_HOST), title: "Recuperar contraseña por correo",
      detail: env.AUTH_SMTP_HOST ? "El equipo puede recuperar su contraseña sin ayuda." : "Sin correo de salida, solo el propietario puede restablecer contraseñas y nadie verifica su correo.",
      steps: ["En Hostinger, llena AUTH_SMTP_HOST, AUTH_SMTP_PORT, AUTH_SMTP_USER, AUTH_SMTP_PASSWORD y AUTH_SMTP_FROM.", "Vuelve a publicar."],
    },
  ];
}

export async function securityOverview(organizationId: string): Promise<SecurityOverview> {
  const [state, list] = await Promise.all([readState(organizationId), checks()]);
  return { ...state, checks: list };
}

let running: Promise<void> | null = null;

/** Dos personas (o dos toques) comparten la misma revisión. */
export async function runSecurityScan(organizationId: string): Promise<void> {
  running ??= (async () => {
    const found = await findVulnerabilities();
    const next = mergeScan(await readState(organizationId), found, dependencies.length, new Date().toISOString());
    const { dir, path } = file(organizationId);
    await mkdir(dir, { recursive: true });
    const temporary = resolve(dir, `tmp-${randomBytes(8).toString("hex")}`);
    await writeFile(temporary, JSON.stringify(next), "utf8");
    await rename(temporary, path);
  })().finally(() => { running = null; });
  return running;
}
