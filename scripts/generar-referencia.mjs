#!/usr/bin/env node
/**
 * Genera `docs/REFERENCIA.md` leyendo el código: pantallas, API, tablas,
 * migraciones, procesos de fondo y variables. No toca la base ni la red.
 *
 *   pnpm docs:referencia            escribe el archivo
 *   pnpm docs:referencia --check    falla si el archivo quedó atrasado
 */
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "docs", "REFERENCIA.md");
const read = (file) => readFileSync(path.join(root, file), "utf8");
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cell = (text) => text.replaceAll("|", "\\|").replace(/\s+/g, " ").trim();

function walk(dir, name) {
  return readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const full = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return walk(full, name);
    return entry.name === name ? [full] : [];
  });
}

const urlOf = (file, name) =>
  file.replace(/^src\/app/, "").replace(`/${name}`, "").replace(/\/\([^/]+\)/g, "") || "/";

/** Primera frase de un comentario, recortada: aquí solo orienta. */
function summary(comment) {
  const text = cell(comment.replace(/^\s*\/?\*+\/?/gm, "").replaceAll("*/", ""));
  const first = text.match(/^.*?[.:](?=\s|$)/)?.[0] ?? text;
  const clean = first.replace(/:$/, ".");
  return clean.length > 160 ? `${clean.slice(0, 157).trimEnd()}…` : clean;
}

// --- API -------------------------------------------------------------------
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];
const GUARDS = ["withOwner", "withAdmin", "withManager", "withOwnRecord", "withPermission", "withAuth"];
const GUARD_TEXT = {
  withOwner: "Propietario",
  withAdmin: "Administración",
  withManager: "Administración",
  withOwnRecord: "Sesión; el asesor, solo lo suyo",
  withAuth: "Sesión",
};

const apiFiles = walk("src/app/api", "route.ts").filter((file) => !file.startsWith("src/app/api/dev/"));
const apiGroups = new Map();
for (const file of apiFiles) {
  const source = read(file);
  const methods = METHODS.filter((method) =>
    new RegExp(`export\\s+(?:async\\s+function|function|const)\\s+${method}\\b|export\\s*\\{[^}]*\\b${method}\\b`).test(source)
  );
  const access = new Set();
  for (const guard of GUARDS) {
    if (!new RegExp(`\\b${guard}\\s*[(<]`).test(source)) continue;
    if (guard === "withPermission") {
      for (const match of source.matchAll(/withPermission\s*(?:<[^>]*>)?\(\s*"([^"]+)"/g)) access.add(`\`${match[1]}\``);
    } else access.add(GUARD_TEXT[guard]);
  }
  const url = urlOf(file, "route.ts");
  const group = url.split("/")[2] ?? "";
  if (!apiGroups.has(group)) apiGroups.set(group, []);
  apiGroups.get(group).push({ url, methods, access: [...access].join(", ") || "Propio de la ruta" });
}

// --- Tablas ----------------------------------------------------------------
const schema = read("src/lib/db/schema.ts");
const tables = [...schema.matchAll(/((?:\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*)?)export const (\w+) = pgTable\(\s*"([^"]+)"/g)].map(
  (match) => ({ name: match[3], variable: match[2], text: match[1] ? summary(match[1]) : "" })
);

// --- Migraciones, variables y procesos -------------------------------------
const migrations = JSON.parse(read("drizzle/meta/_journal.json")).entries;
const last = migrations.at(-1);

const variables = new Map();
for (const match of read("src/lib/env.ts").split("const envSchema")[1].split("export type Env")[0].matchAll(/^ {2}([A-Z][A-Z0-9_]+):\s*([\s\S]*?),\n(?= {2}(?:[A-Z]|\/\/)|\}\))/gm)) {
  const optional = /\.optional\(\)|\.default\(/.test(match[2]);
  variables.set(match[1], optional ? "No" : "Sí");
}
for (const match of read(".env.example").matchAll(/^#?\s?([A-Z][A-Z0-9_]+)=/gm)) {
  if (!variables.has(match[1])) variables.set(match[1], "No");
}

const workers = [...read("src/instrumentation.ts").matchAll(/await start\("([^"]+)", (\w+)/g)].map((m) => m[1]);
const pages = walk("src/app", "page.tsx").map((file) => ({ url: urlOf(file, "page.tsx"), file })).sort((a, b) => byText(a.url, b.url));

const lines = [
  "# Referencia técnica del CRM",
  "",
  "> Archivo generado con `pnpm docs:referencia`. No lo edites a mano: se lee del código.",
  "> La explicación de cada parte está en el [manual del sistema](MANUAL.md).",
  "",
  "| Qué | Cuántas |",
  "| --- | --- |",
  `| Pantallas | ${pages.length} |`,
  `| Direcciones de API | ${apiFiles.length} |`,
  `| Tablas declaradas en \`schema.ts\` | ${tables.length} |`,
  `| Migraciones registradas | ${migrations.length} (última: \`${last.tag}\`, \`when\` ${last.when}) |`,
  `| Procesos de fondo | ${workers.length} |`,
  `| Variables de entorno | ${variables.size} |`,
  "",
  "## Pantallas",
  "",
  "| Dirección | Archivo |",
  "| --- | --- |",
  ...pages.map((page) => `| \`${page.url}\` | \`${page.file}\` |`),
  "",
  "## API",
  "",
  "«Propio de la ruta» quiere decir que no usa los ayudantes de sesión: comprueba otra cosa (firma, clave o token) o es pública.",
  "",
];
for (const [group, routes] of [...apiGroups].sort((a, b) => byText(a[0], b[0]))) {
  lines.push(`### /api/${group}`, "", "| Dirección | Métodos | Acceso |", "| --- | --- | --- |");
  for (const route of routes.sort((a, b) => byText(a.url, b.url))) {
    lines.push(`| \`${route.url}\` | ${route.methods.join(", ") || "—"} | ${route.access} |`);
  }
  lines.push("");
}
lines.push("## Tablas", "", "| Tabla | Nombre en el código | Para qué |", "| --- | --- | --- |");
for (const table of tables.sort((a, b) => byText(a.name, b.name))) {
  lines.push(`| \`${table.name}\` | \`${table.variable}\` | ${table.text} |`);
}
lines.push(
  "",
  "## Procesos de fondo",
  "",
  "Arrancan con la aplicación desde `src/instrumentation.ts`.",
  "",
  ...workers.map((worker) => `- ${worker}`),
  "",
  "## Variables de entorno",
  "",
  "La guía de cada una está en `.env.example`. Los valores reales nunca se escriben en el repositorio.",
  "",
  "| Variable | Obligatoria |",
  "| --- | --- |",
  ...[...variables].sort((a, b) => byText(a[0], b[0])).map(([name, required]) => `| \`${name}\` | ${required} |`),
  ""
);

const output = lines.join("\n");
if (process.argv.includes("--check")) {
  let current = "";
  try {
    current = readFileSync(target, "utf8");
  } catch {
    // Sin archivo: se trata como atrasado.
  }
  if (current !== output) {
    console.error("docs/REFERENCIA.md está atrasado. Ejecuta: pnpm docs:referencia");
    process.exit(1);
  }
  console.log("docs/REFERENCIA.md está al día.");
} else {
  writeFileSync(target, output);
  console.log(`docs/REFERENCIA.md: ${pages.length} pantallas, ${apiFiles.length} rutas, ${tables.length} tablas.`);
}
