import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const inserted: string[] = [];
let erased: { hash: string }[] = [];
const mails = [{ seq: 1, uid: 1, id: "<uno@e2e.test>" }, { seq: 2, uid: 2, id: "<dos@e2e.test>" }];
vi.mock("@/lib/db", async () => {
  const schema = await vi.importActual<typeof import("@/lib/db/schema")>("@/lib/db/schema");
  const rows = (table: unknown) => (table === schema.emailAccount ? [{ enabled: true, organizationId: "org", smtpPassCipher: "", imapPassCipher: "" }] : table === schema.emailDeleted ? erased : []);
  return { schema, getDb: () => ({
    select: () => ({ from: (table: unknown) => ({ where: () => Object.assign(Promise.resolve(rows(table)), { limit: async () => rows(table) }) }) }),
    insert: () => ({ values: (value: { messageId: string }) => { inserted.push(value.messageId); return { onConflictDoNothing: async () => undefined }; } }),
  }) };
});
vi.mock("@/lib/crypto", () => ({ decryptSecret: () => "x", encryptSecret: () => ({}) }));
vi.mock("@/server/email/mail-host", () => ({ createSmtpTransport: vi.fn(), createImapClient: async () => ({
  connect: async () => undefined, logout: async () => undefined, getMailboxLock: async () => ({ release: () => undefined }),
  async *fetch(range: unknown) { for (const mail of mails) if (range === "1:*" || (range as number[]).includes(mail.seq)) yield { ...mail, envelope: { messageId: mail.id }, source: Buffer.from(`Message-ID: ${mail.id}\r\nFrom: a@e2e.test\r\nSubject: x\r\n\r\nhola`) }; },
}) }));
const { syncInbox } = await import("@/server/email/service");

describe("sincronizar después de eliminar", () => {
  beforeEach(() => { inserted.length = 0; erased = []; });
  it("baja lo nuevo", async () => { expect(await syncInbox("org", "em")).toBe(2); expect(inserted).toEqual(mails.map((mail) => mail.id)); });
  it("no vuelve a bajar lo eliminado", async () => {
    erased = [{ hash: createHash("sha256").update("<uno@e2e.test>").digest("hex") }];
    expect(await syncInbox("org", "em")).toBe(1);
    expect(inserted).toEqual(["<dos@e2e.test>"]);
  });
});
