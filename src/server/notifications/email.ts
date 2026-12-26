import type { schema } from "@/lib/db";
import { priorityRank, type Priority } from "@/lib/notifications/catalog";
import { notificationEmailSchema, type NotificationEmailConfig, type NotificationEmailOverview } from "@/lib/notifications/email";
import { getEnv } from "@/lib/env";
import { createSmtpTransport } from "@/server/email/mail-host";
import { getEmailAccountCredentials, listEmailAccounts } from "@/server/email/service";
import { readOrganizationMetadata, updateOrganizationMetadata } from "@/server/organization-metadata";
import { NotificationRuleError } from "./admin";

type NotificationRow = typeof schema.notification.$inferSelect;

/** Vive en los ajustes del negocio, junto a marca y datos de empresa: sin tabla propia. */
const KEY = "notificationEmail";
const DEFAULT: NotificationEmailConfig = { enabled: false, accountId: null, recipients: [], minPriority: "media" };

export async function emailConfig(organizationId: string): Promise<NotificationEmailConfig> {
  const parsed = notificationEmailSchema.safeParse((await readOrganizationMetadata(organizationId))?.[KEY]);
  return parsed.success ? parsed.data : DEFAULT;
}

export async function emailOverview(organizationId: string): Promise<NotificationEmailOverview> {
  const [config, accounts] = await Promise.all([emailConfig(organizationId), listEmailAccounts(organizationId)]);
  return { ...config, accounts: accounts.map(({ id, label, email, enabled }) => ({ id, label: label && label !== email ? `${label} (${email})` : email, enabled })) };
}

export async function saveEmailConfig(organizationId: string, config: NotificationEmailConfig): Promise<NotificationEmailOverview> {
  if (config.accountId && !(await listEmailAccounts(organizationId)).some((account) => account.id === config.accountId)) {
    throw new NotificationRuleError(404, "Esa cuenta de correo ya no existe. Elige otra.");
  }
  await updateOrganizationMetadata(organizationId, (metadata) => { metadata[KEY] = config; });
  return { ...await emailOverview(organizationId), ...config };
}

export async function emailWanted(organizationId: string, priority: Priority): Promise<boolean> {
  const config = await emailConfig(organizationId);
  return config.enabled && priorityRank(priority) >= priorityRank(config.minPriority);
}

const escape = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
/** Un salto de línea en el asunto permitiría agregar destinatarios. */
const oneLine = (text: string) => text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim();

export function composeEmail(input: { title: string; body: string | null; href: string | null; base: string }) {
  const link = new URL(input.href?.startsWith("/") && !input.href.startsWith("//") ? input.href : "/notificaciones", input.base).toString();
  const footer = "Recibes este correo porque administración lo agregó en Ajustes → Notificaciones → Correos.";
  return {
    subject: oneLine(input.title).slice(0, 200),
    text: [input.title, input.body, `Abrir en el CRM: ${link}`, footer].filter(Boolean).join("\n\n"),
    // Sin botón ni diseño de boletín: un aviso personal que parece publicidad acaba en no deseados.
    html: `<!doctype html><html lang="es"><body style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#111827"><p><strong>${escape(input.title)}</strong></p>${input.body ? `<p>${escape(input.body)}</p>` : ""}<p>Abrir en el CRM: <a href="${escape(link)}">${escape(link)}</a></p><p style="font-size:13px;color:#4b5563">${footer}</p></body></html>`,
  };
}

/** Quién ya recibió cada aviso: si falla uno de diez, el reintento no repite los otros nueve. */
const delivered = new Map<string, Set<string>>();
const REMEMBER = 500;

/**
 * Un correo por persona, dirigido a ella. Antes salía uno solo a la propia
 * cuenta con todos en copia oculta: nadie ve los correos de los demás en
 * ninguno de los dos casos, pero así lo mandan también los que envían basura y
 * Gmail lo apartaba.
 */
async function send(organizationId: string, config: NotificationEmailConfig, mail: ReturnType<typeof composeEmail>, key?: string): Promise<void> {
  const account = config.accountId ? await getEmailAccountCredentials(organizationId, config.accountId) : null;
  if (!account) throw new Error("La cuenta de correo no existe o está apagada. Revísala en Ajustes → Correo.");
  const transport = await createSmtpTransport(account);
  // Sin nombre, el remitente llega como una dirección suelta y da menos confianza.
  const label = account.label && account.label !== account.emailAddress ? account.label : "";
  const name = oneLine(account.fromName || label).slice(0, 255);
  const done = (key && delivered.get(key)) || new Set<string>();
  let failure: unknown = null;
  for (const to of config.recipients) {
    if (done.has(to)) continue;
    try {
      await transport.sendMail({
        from: name ? { name, address: account.emailAddress } : account.emailAddress,
        to,
        // Lo manda un sistema: evita respuestas automáticas de «estoy fuera».
        headers: { "Auto-Submitted": "auto-generated", "X-Auto-Response-Suppress": "All" },
        ...mail,
      });
      done.add(to);
    } catch (error) {
      failure ??= error;
    }
  }
  if (!key) { if (failure) throw failure; return; }
  if (!failure) { delivered.delete(key); return; }
  delivered.set(key, done);
  if (delivered.size > REMEMBER) delivered.delete(delivered.keys().next().value!);
  throw failure;
}

/** Entrega de un aviso. Devuelve el motivo si ya no corresponde enviarlo. */
export async function sendNotificationEmail(notification: NotificationRow): Promise<string | void> {
  const config = await emailConfig(notification.organizationId);
  if (!config.enabled) return "Los avisos por correo se apagaron antes de enviarlo";
  await send(notification.organizationId, config, composeEmail({ ...notification, base: getEnv().APP_BASE_URL }), notification.id);
}

/** Prueba con lo que hay guardado; el error del servidor de correo se explica, no se registra como falla. */
export async function sendTestEmail(organizationId: string): Promise<{ sent: number }> {
  const config = await emailConfig(organizationId);
  if (!config.enabled) throw new NotificationRuleError(422, "Enciende los avisos por correo y guarda antes de probar.");
  try {
    await send(organizationId, config, composeEmail({ title: "Los avisos del CRM ya llegan a este correo", body: "Aquí recibirás lo que pase con tus clientes, citas y cobros, según lo que elegiste en Ajustes.", href: null, base: getEnv().APP_BASE_URL }));
  } catch (error) {
    throw new NotificationRuleError(422, `No se pudo enviar. ${error instanceof Error ? oneLine(error.message).slice(0, 200) : ""}`.trim());
  }
  return { sent: config.recipients.length };
}
