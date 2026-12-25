import { withPermission, requireAdvisorSettingsModule, parseBody, apiError } from "@/lib/api";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { encryptSecret } from "@/lib/crypto";
import { assertMailServers, MailHostError } from "@/server/email/mail-host";
import { deleteEmailAccount } from "@/server/email/service";

export const dynamic = "force-dynamic";

type _Params = { params: Promise<{ id: string }> };

/** DELETE — eliminar cuenta de email */
export const DELETE = withPermission("settings:access", async (session, _req, { params }) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/email");
  if (blocked) return blocked;
  const { id } = await params;
  await deleteEmailAccount(session.organizationId, id);
  return Response.json({ ok: true });
});

/**
 * `enabled` es la única que puede venir sola: la fila de Ajustes → Email tiene
 * su botón de Activar/Desactivar y no tiene sentido que reenvíe la contraseña
 * para apagar una cuenta. Las demás son el formulario de edición y van juntas.
 */
const patchSchema = z
  .object({
    label: z.string().max(255).optional(),
    email: z.string().email().optional(),
    imapHost: z.string().min(1).optional(),
    imapPort: z.number().int().min(1).max(65535).optional(),
    smtpHost: z.string().min(1).optional(),
    smtpPort: z.number().int().min(1).max(65535).optional(),
    username: z.string().min(1).optional(),
    password: z.string().optional(),
    enabled: z.boolean().optional(),
  })
  .refine(
    (d) =>
      d.enabled !== undefined ||
      (d.email && d.imapHost && d.imapPort && d.smtpHost && d.smtpPort && d.username),
    "Faltan los datos de la cuenta (o manda solo `enabled`)"
  );

function sameHost(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

export const PATCH = withPermission("settings:access", async (session, req: Request, { params }: _Params) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/email");
  if (blocked) return blocked;
  const { id } = await params;
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;
  const input = body.data;
  if (input.email) {
    try {
      assertMailServers({ imapHost: input.imapHost!, imapPort: input.imapPort!, smtpHost: input.smtpHost!, smtpPort: input.smtpPort! });
    } catch (error) {
      if (error instanceof MailHostError) return apiError(422, "mail_host_refused", error.message);
      throw error;
    }
  }
  // Sin esto bastaba con apuntar la cuenta a otro servidor y pulsar «Probar»
  // para que el CRM le entregara la contraseña guardada.
  if (input.email && !input.password) {
    const [current] = await getDb()
      .select({
        imapHost: schema.emailAccount.imapHost,
        imapPort: schema.emailAccount.imapPort,
        smtpHost: schema.emailAccount.smtpHost,
        smtpPort: schema.emailAccount.smtpPort,
      })
      .from(schema.emailAccount)
      .where(scoped(schema.emailAccount.organizationId, session.organizationId, eq(schema.emailAccount.id, id)))
      .limit(1);
    if (!current) return apiError(404, "not_found", "Cuenta no encontrada");
    if (
      !sameHost(current.imapHost, input.imapHost!) ||
      !sameHost(current.smtpHost, input.smtpHost!) ||
      current.imapPort !== input.imapPort ||
      current.smtpPort !== input.smtpPort
    ) {
      return apiError(422, "password_required", "Para cambiar el servidor o el puerto, escribe otra vez la contraseña de la cuenta.");
    }
  }
  const secret = input.password ? encryptSecret(input.password) : null;
  const [account] = await getDb().update(schema.emailAccount).set({
    ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    ...(input.email
      ? {
          label: input.label ?? input.email,
          emailAddress: input.email,
          imapHost: input.imapHost!,
          imapPort: input.imapPort!,
          imapSecure: input.imapPort === 993,
          smtpHost: input.smtpHost!,
          smtpPort: input.smtpPort!,
          smtpSecure: input.smtpPort === 465,
          smtpUser: input.username!,
          imapUser: input.username!,
        }
      : {}),
    ...(secret ? { smtpPassCipher: secret.cipher, smtpPassIv: secret.iv, smtpPassTag: secret.tag, imapPassCipher: secret.cipher, imapPassIv: secret.iv, imapPassTag: secret.tag } : {}),
    updatedAt: new Date(),
  }).where(scoped(schema.emailAccount.organizationId, session.organizationId, eq(schema.emailAccount.id, id))).returning({ id: schema.emailAccount.id });
  if (!account) return apiError(404, "not_found", "Cuenta no encontrada");
  return Response.json({ ok: true });
});
