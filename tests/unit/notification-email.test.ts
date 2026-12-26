import { beforeEach, describe, expect, it, vi } from "vitest";
import { notificationEmailSchema } from "@/lib/notifications/email";

const sendMail = vi.fn();
let metadata: Record<string, unknown> = {};
vi.mock("@/server/organization-metadata", () => ({
  readOrganizationMetadata: async () => metadata,
  updateOrganizationMetadata: async (_: string, change: (value: Record<string, unknown>) => void) => change(metadata),
}));
vi.mock("@/server/email/service", () => ({
  listEmailAccounts: async () => [{ id: "em_1", label: "Ventas", email: "ventas@e2e.test", enabled: true }],
  getEmailAccountCredentials: async (_: string, id: string) => id === "em_1" ? { emailAddress: "ventas@e2e.test", fromName: "CRM" } : null,
}));
vi.mock("@/server/email/mail-host", () => ({ createSmtpTransport: async () => ({ sendMail }) }));
vi.mock("@/lib/env", () => ({ getEnv: () => ({ APP_BASE_URL: "https://crm.test" }) }));
const { composeEmail, emailWanted, saveEmailConfig, sendNotificationEmail, sendTestEmail } = await import("@/server/notifications/email");

const config = { enabled: true, accountId: "em_1", recipients: ["a@e2e.test", "b@e2e.test"], minPriority: "media" as const };
const notice = { organizationId: "org", title: "Pago recibido", body: "$1,200.00", href: "/balance" } as never;

describe("avisos por correo", () => {
  beforeEach(() => { metadata = {}; sendMail.mockReset(); });

  it("pide cuenta y destinatario para encenderse, y no repite correos", () => {
    expect(notificationEmailSchema.safeParse({ ...config, recipients: [] }).success).toBe(false);
    expect(notificationEmailSchema.safeParse({ ...config, accountId: null }).success).toBe(false);
    expect(notificationEmailSchema.safeParse({ ...config, enabled: false, recipients: [], accountId: null }).success).toBe(true);
    expect(notificationEmailSchema.parse({ ...config, recipients: ["A@e2e.test", "a@e2e.test "] }).recipients).toEqual(["a@e2e.test"]);
    expect(notificationEmailSchema.safeParse({ ...config, recipients: ["no-es-correo"] }).success).toBe(false);
  });

  it("respeta la importancia mínima y viene apagado", async () => {
    expect(await emailWanted("org", "critica")).toBe(false);
    await saveEmailConfig("org", config);
    expect(await emailWanted("org", "alta")).toBe(true);
    expect(await emailWanted("org", "baja")).toBe(false);
  });

  it("manda un solo correo, con los destinatarios ocultos entre sí", async () => {
    await saveEmailConfig("org", config);
    expect(await sendNotificationEmail(notice)).toBeUndefined();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0]![0]).toMatchObject({ to: "ventas@e2e.test", bcc: config.recipients, subject: "Pago recibido" });
    expect(sendMail.mock.calls[0]![0].text).toContain("https://crm.test/balance");
  });

  it("si se apagó antes de salir, no se envía y dice por qué", async () => {
    await saveEmailConfig("org", { ...config, enabled: false });
    expect(await sendNotificationEmail(notice)).toContain("se apagaron");
    expect(sendMail).not.toHaveBeenCalled();
  });

  it("el contenido no puede inyectar cabeceras, etiquetas ni enlaces ajenos", () => {
    const mail = composeEmail({ title: "Hola\r\nBcc: x@y.z", body: "<img src=x>", href: "//malo.test", base: "https://crm.test" });
    expect(mail.subject).toBe("Hola Bcc: x@y.z");
    expect(mail.html).not.toContain("<img");
    expect(mail.html).toContain("https://crm.test/notificaciones");
  });

  it("una prueba fallida explica el motivo", async () => {
    await saveEmailConfig("org", config);
    sendMail.mockRejectedValueOnce(new Error("Invalid login"));
    await expect(sendTestEmail("org")).rejects.toThrow("Invalid login");
  });
});
