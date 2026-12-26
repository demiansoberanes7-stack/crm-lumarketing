import { z } from "zod";
import { PRIORITIES } from "./catalog";

export const MAX_NOTIFICATION_EMAILS = 10;

/** A qué correos llegan los avisos, desde qué cuenta y a partir de qué importancia. */
export const notificationEmailSchema = z.object({
  enabled: z.boolean(),
  accountId: z.string().max(255).nullable(),
  recipients: z.array(z.string().trim().toLowerCase().pipe(z.email("Revisa que los correos estén bien escritos."))).max(MAX_NOTIFICATION_EMAILS, `Máximo ${MAX_NOTIFICATION_EMAILS} correos.`)
    .transform((list) => [...new Set(list)]),
  minPriority: z.enum(PRIORITIES),
}).superRefine((value, context) => {
  if (!value.enabled) return;
  if (!value.accountId) context.addIssue({ code: "custom", path: ["accountId"], message: "Elige la cuenta desde la que se envían." });
  if (value.recipients.length === 0) context.addIssue({ code: "custom", path: ["recipients"], message: "Agrega al menos un correo." });
});
export type NotificationEmailConfig = z.infer<typeof notificationEmailSchema>;
export type NotificationEmailOverview = NotificationEmailConfig & { accounts: { id: string; label: string; enabled: boolean }[] };
