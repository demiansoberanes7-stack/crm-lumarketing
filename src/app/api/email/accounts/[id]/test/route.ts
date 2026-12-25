import { withPermission, requireAdvisorSettingsModule, apiError } from "@/lib/api";
import { CUENTA_MUDA, getEmailAccountCredentials } from "@/server/email/service";
import { createImapClient, createSmtpTransport, MailHostError } from "@/server/email/mail-host";
import { recordDiagnostic } from "@/server/diagnostics/logger";
import { safeDiagnosticText } from "@/server/diagnostics/redact";

export const POST = withPermission("settings:access", async (session, _req: Request, { params }: { params: Promise<{ id: string }> }) => {
  const blocked = await requireAdvisorSettingsModule(session, "/settings/email");
  if (blocked) return blocked;
  const creds = await getEmailAccountCredentials(session.organizationId, (await params).id);
  if (!creds) return apiError(404, "not_found", CUENTA_MUDA);
  let imap: Awaited<ReturnType<typeof createImapClient>> | undefined;
  let smtp: Awaited<ReturnType<typeof createSmtpTransport>> | undefined;
  try {
    imap = await createImapClient(creds, 10_000);
    smtp = await createSmtpTransport(creds, 10_000);
    await imap.connect();
    await smtp.verify();
    return Response.json({
      ok: true,
      message: "Conexión IMAP/SMTP verificada. Esto no comprueba la llegada a Inbox; configura SPF, DKIM y DMARC en el DNS del dominio remitente.",
    });
  } catch (error) {
    if (error instanceof MailHostError) return apiError(422, "mail_host_refused", error.message);
    await recordDiagnostic({
      organizationId: session.organizationId,
      source: "email",
      code: "connection_failed",
      severity: "warning",
      error,
      metadata: { operation: "verify-imap-smtp", provider: "smtp-imap", requestId: (await params).id },
    });
    const detail = error instanceof Error ? safeDiagnosticText(error.message, 500) : "Error de conexión";
    return apiError(422, "connection_failed", `No se pudo validar IMAP/SMTP: ${detail}`);
  }
  finally { imap?.close(); smtp?.close(); }
});
