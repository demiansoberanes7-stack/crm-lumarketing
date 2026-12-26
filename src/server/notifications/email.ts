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
    html: `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#111827"><h2 style="font-size:18px;margin:24px 0 8px">${escape(input.title)}</h2>${input.body ? `<p style="font-size:15px;line-height:1.5;margin:0 0 16px">${escape(input.body)}</p>` : ""}<p><a href="${escape(link)}" style="display:inline-block;background:#111827;color:#ffffff;text-decoration:none;padding:11px 18px;border-radius:10px;font-weight:bold">Abrir en el CRM</a></p><p style="font-size:12px;color:#6b7280;margin-top:24px">${footer}</p></div>`,
  };
}

async function send(organizationId: string, config: NotificationEmailConfig, mail: ReturnType<typeof composeEmail>): Promise<void> {
  const account = config.accountId ? await getEmailAccountCredentials(organizationId, config.accountId) : null;
  if (!account) throw new Error("La cuenta de correo no existe o está apagada. Revísala en Ajustes → Correo.");
  const transport = await createSmtpTransport(account);
  const fromName = account.fromName ? oneLine(account.fromName).slice(0, 255) : "";
  await transport.sendMail({
    from: fromName ? { name: fromName, address: account.emailAddress } : account.emailAddress,
    to: account.emailAddress,
    // Con copia oculta: quienes reciben no ven los correos de los demás.
    bcc: config.recipients,
    ...mail,
  });
}

/** Entrega de un aviso. Devuelve el motivo si ya no corresponde enviarlo. */
export async function sendNotificationEmail(notification: NotificationRow): Promise<string | void> {
  const config = await emailConfig(notification.organizationId);
  if (!config.enabled) return "Los avisos por correo se apagaron antes de enviarlo";
  await send(notification.organizationId, config, composeEmail({ ...notification, base: getEnv().APP_BASE_URL }));
}

/** Prueba con lo que hay guardado; el error del servidor de correo se explica, no se registra como falla. */
export async function sendTestEmail(organizationId: string): Promise<{ sent: number }> {
  const config = await emailConfig(organizationId);
  if (!config.enabled) throw new NotificationRuleError(422, "Enciende los avisos por correo y guarda antes de probar.");
  try {
    await send(organizationId, config, composeEmail({ title: "Prueba de avisos del CRM", body: "Si lees esto, los avisos por correo ya funcionan.", href: null, base: getEnv().APP_BASE_URL }));
  } catch (error) {
    throw new NotificationRuleError(422, `No se pudo enviar. ${error instanceof Error ? oneLine(error.message).slice(0, 200) : ""}`.trim());
  }
  return { sent: config.recipients.length };
}
