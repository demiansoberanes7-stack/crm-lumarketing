/**
 * Email Service — buzón Hostinger con IMAP/SMTP.
 *
 * nodemailer para enviar, imapflow para recibir, mailparser para parsear.
 * Cuentas por organización, inbox unificado, threading, match contactos.
 */
import { notifySoon } from "@/server/notifications/events";
import { createHash } from "node:crypto";
import { eq, and, desc, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { decryptSecret, encryptSecret } from "@/lib/crypto";
import { sanitizeHeaderValue } from "@/lib/email-format";
import { createImapClient, createSmtpTransport } from "@/server/email/mail-host";


export type EmailAccountInput = {
  label?: string;
  email: string;
  imapHost: string;
  imapPort: number;
  smtpHost: string;
  smtpPort: number;
  username: string;
  password: string;
};

/** Crear cuenta de email */
export async function createEmailAccount(
  organizationId: string,
  input: EmailAccountInput
): Promise<string> {
  const db = getDb();
  const id = newId("emailAccount");

  const encryptedPassword = encryptSecret(input.password);

  await db.insert(schema.emailAccount).values({
    id,
    organizationId,
    label: input.label ?? input.email,
    emailAddress: input.email,
    smtpHost: input.smtpHost,
    smtpPort: input.smtpPort,
    smtpSecure: input.smtpPort === 465,
    smtpUser: input.username,
    smtpPassCipher: encryptedPassword.cipher,
    smtpPassIv: encryptedPassword.iv,
    smtpPassTag: encryptedPassword.tag,
    imapHost: input.imapHost,
    imapPort: input.imapPort,
    imapSecure: input.imapPort === 993,
    imapUser: input.username,
    imapPassCipher: encryptedPassword.cipher,
    imapPassIv: encryptedPassword.iv,
    imapPassTag: encryptedPassword.tag,
  });

  return id;
}

/** Listar cuentas de email de una organización */
export async function listEmailAccounts(organizationId: string) {
  const db = getDb();
  return db
    .select({
      id: schema.emailAccount.id,
      label: schema.emailAccount.label,
      email: schema.emailAccount.emailAddress,
      enabled: schema.emailAccount.enabled,
      imapHost: schema.emailAccount.imapHost,
      imapPort: schema.emailAccount.imapPort,
      smtpHost: schema.emailAccount.smtpHost,
      smtpPort: schema.emailAccount.smtpPort,
      username: schema.emailAccount.smtpUser,
    })
    .from(schema.emailAccount)
    .where(scoped(schema.emailAccount.organizationId, organizationId))
    .orderBy(schema.emailAccount.createdAt);
}

/**
 * `getEmailAccountCredentials` devuelve null también con la cuenta apagada, y
 * decir "no encontrada" mandaba al usuario a buscar una cuenta que sí estaba
 * ahí, solo que con el interruptor en Off.
 */
export const CUENTA_MUDA =
  "La cuenta no existe o está apagada (Ajustes → Email).";

/**
 * La cuenta no se puede usar: no existe, el interruptor está en Off o su
 * cifrado no abre. Es un estado de configuración, no una falla del servidor
 * de correo, así que quien lo capture debe mostrarlo sin registrarlo como
 * error (abrir el buzón de una cuenta apagada llenaba Diagnóstico de ruido).
 */
export class EmailAccountUnavailableError extends Error {}

/** Obtener credentials de una cuenta para IMAP/SMTP */
export async function getEmailAccountCredentials(organizationId: string, accountId: string) {
  const db = getDb();
  const [account] = await db
    .select()
    .from(schema.emailAccount)
    .where(scoped(schema.emailAccount.organizationId, organizationId, eq(schema.emailAccount.id, accountId)))
    .limit(1);

  if (!account || !account.enabled) return null;

  // Un cifrado que no abre (llave rotada, fila restaurada de otra instancia) se
  // trata como cuenta no usable: el envío falla con el mensaje de siempre en
  // vez de reventar con un 500 y perder lo que el usuario estaba escribiendo.
  try {
    const smtpPassword = decryptSecret({
      cipher: account.smtpPassCipher,
      iv: account.smtpPassIv,
      tag: account.smtpPassTag,
    });

    return {
      ...account,
      smtpPassword,
      imapPassword: decryptSecret({ cipher: account.imapPassCipher, iv: account.imapPassIv, tag: account.imapPassTag }),
      smtpUser: account.smtpUser,
      smtpHost: account.smtpHost,
      smtpPort: account.smtpPort,
      smtpSecure: account.smtpSecure,
      imapUser: account.imapUser,
      imapHost: account.imapHost,
      imapPort: account.imapPort,
      imapSecure: account.imapSecure,
    };
  } catch {
    return null;
  }
}

/** Eliminar cuenta de email */
export async function deleteEmailAccount(organizationId: string, accountId: string) {
  const db = getDb();
  await db
    .delete(schema.emailAccount)
    .where(
      scoped(
        schema.emailAccount.organizationId,
        organizationId,
        eq(schema.emailAccount.id, accountId)
      )
    );
}

/** Fecha que trae el correo. Una futura (reloj mal puesto o a propósito) lo dejaría siempre arriba. */
export function mailDate(value: Date | string | null | undefined, now = new Date()): Date | null {
  const date = value ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime()) || date.getTime() <= 0) return null;
  return date > now ? now : date;
}

/** Sincronizar inbox de una cuenta (fetch IMAP) */
export async function syncInbox(organizationId: string, accountId: string): Promise<number> {
  const creds = await getEmailAccountCredentials(organizationId, accountId);
  if (!creds) throw new EmailAccountUnavailableError(CUENTA_MUDA);

  const { simpleParser } = await import("mailparser");

  const client = await createImapClient(creds);

  let synced = 0;

  try {
    await client.connect();
    const lock = await client.getMailboxLock("INBOX");

    try {
      const db = getDb();
      let processed = 0;
      const MAX_SYNC = 500;

      // Paso 1 (barato): solo el envelope de todo el inbox, para conocer los
      // Message-ID sin descargar cuerpos. El poller corre cada 3 min: bajar el
      // source de los 500 correos en cada barrido es inútil si ya están en BD.
      const unknown: Array<{ seq: number; uid: number }> = [];
      const seenIds = new Set<string>();
      const known = new Map((await db
        .select({ id: schema.emailMessage.id, messageId: schema.emailMessage.messageId, createdAt: schema.emailMessage.createdAt, direction: schema.emailMessage.direction })
        .from(schema.emailMessage)
        .where(scoped(schema.emailMessage.organizationId, organizationId, eq(schema.emailMessage.accountId, accountId)))).map((row) => [row.messageId, row]));
      const erased = new Set((await db.select({ hash: schema.emailDeleted.messageHash }).from(schema.emailDeleted)
        .where(scoped(schema.emailDeleted.organizationId, organizationId, eq(schema.emailDeleted.accountId, accountId)))).map((row) => row.hash));
      const wrongDate: { id: string; date: Date }[] = [];
      for await (const msg of client.fetch("1:*", { envelope: true, uid: true })) {
        const messageId = msg.envelope?.messageId ?? `${msg.uid}@${accountId}`;
        if (seenIds.has(messageId)) continue;
        seenIds.add(messageId);
        // Lo eliminado sigue en el servidor de correo: aquí no vuelve a entrar.
        if (erased.has(messageHash(messageId))) continue;
        const existing = known.get(messageId);
        if (!existing) unknown.push({ seq: msg.seq, uid: msg.uid });
        else if (existing.direction === "inbound") {
          // Antes se guardaba la hora de la descarga: todo el buzón decía lo mismo.
          const date = mailDate(msg.envelope?.date);
          if (date && Math.abs(date.getTime() - existing.createdAt.getTime()) > 60_000) wrongDate.push({ id: existing.id, date });
        }
        if (unknown.length >= MAX_SYNC) break;
      }

      for (const { id, date } of wrongDate) {
        await db.update(schema.emailMessage).set({ createdAt: date })
          .where(scoped(schema.emailMessage.organizationId, organizationId, eq(schema.emailMessage.id, id)));
      }

      // Paso 2: el cuerpo solo de los que faltan.
      if (unknown.length > 0) {
        const seqKeys = unknown.map((m) => m.seq);
        for await (const msg of client.fetch(seqKeys, { envelope: true, source: true, uid: true })) {
          if (!msg.source) continue;

          const parsed = await simpleParser(msg.source);
          const messageId = parsed.messageId ?? `${msg.uid}@${accountId}`;
          if (erased.has(messageHash(messageId))) continue;

          // Buscar contacto por email del remitente (TODO: asociar cuando schema.contact tenga campo email)
          const contactId: string | null = null;

          await db.insert(schema.emailMessage).values({
            id: newId("emailMessage"),
            organizationId: creds.organizationId,
            accountId,
            messageId,
            threadId: parsed.inReplyTo ?? null,
            from: parsed.from?.value[0]?.address ?? "",
            to: { value: parsed.to?.value ?? [] },
            cc: parsed.cc ? { value: parsed.cc.value } : null,
            subject: parsed.subject ?? "(sin asunto)",
            bodyText: parsed.text ?? null,
            bodyHtml: parsed.html ? String(parsed.html) : null,
            direction: "inbound",
            contactId,
            seen: false,
            createdAt: mailDate(parsed.date) ?? mailDate(msg.envelope?.date) ?? new Date(),
          }).onConflictDoNothing();

          synced++;
          processed++;
          if (processed >= MAX_SYNC) break;
        }
      }
    } finally {
      lock.release();
    }

    await client.logout();
  } catch (err) {
    await client.logout().catch(() => {});
    throw err;
  }

  if (synced > 0) notifySoon(organizationId, "email.received");
  return synced;
}

/**
 * Corresponsal de un correo ya ingerido: en un entrante es el `from`; en un
 * saliente, el primer destinatario que no somos nosotros. Es el mismo criterio
 * con el que el buzón agrupa y rotula los hilos, así que responder "al hilo"
 * siempre apunta al cliente que escribió y no a una dirección tecleada.
 */
export function emailParticipantOf(
  message: { direction: string; from: string; to: unknown },
  ownEmail: string
): { email: string; name: string | null } {
  const entries =
    (message.to as { value?: Array<{ address?: string; name?: string }> } | null)?.value ?? [];
  const own = ownEmail.trim().toLowerCase();
  // Un saliente dirigido sólo a nuestra cuenta (un envío interno, un CC
  // propio) no tiene a quién responder: se devuelve vacío y el llamador decide,
  // en vez de contestarse a sí mismo por el fallback de la primera entrada.
  const isOurs = (address: string | undefined) => !!address && address.trim().toLowerCase() === own;
  const address = message.direction === "inbound"
    ? message.from
    : (entries.find((entry) => entry.address && !isOurs(entry.address))?.address ?? "");
  const label = entries.find((entry) => entry.address === address)?.name?.trim();
  return { email: address.trim(), name: label && label !== address ? label : null };
}

/** Enviar email con nodemailer */
export async function sendEmail(
  organizationId: string,
  accountId: string,
  input: {
    to: string;
    subject: string;
    text?: string;
    html?: string;
    inReplyTo?: string;
    contactId?: string | null;
    /** Campaña masiva que originó el envío (auditoría en email_message). */
    campaignId?: string | null;
    attachments?: { filename: string; content: string; contentType: string }[];
  }
): Promise<string> {
  const creds = await getEmailAccountCredentials(organizationId, accountId);
  if (!creds) throw new EmailAccountUnavailableError(CUENTA_MUDA);

  const transporter = await createSmtpTransport(creds);

  // Asunto y nombre visible viajan como cabeceras: un CRLF permite añadir un
  // `Bcc:` y desviar el correo. Se limpian aquí, en el único punto por el que
  // pasan todos los envíos (campañas, respuestas, cotizaciones y agente).
  const subject = sanitizeHeaderValue(input.subject, 998);
  const fromName = creds.fromName ? sanitizeHeaderValue(creds.fromName, 255) : "";

  const result = await transporter.sendMail({
    from: fromName
      ? { name: fromName, address: creds.emailAddress }
      : creds.emailAddress,
    to: input.to,
    subject,
    text: input.text,
    html: input.html,
    inReplyTo: input.inReplyTo,
    references: input.inReplyTo ? [input.inReplyTo] : undefined,
    attachments: input.attachments?.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.content, "base64"),
      contentType: a.contentType,
    })),
  });

  // Guardar mensaje enviado en la base
  const db = getDb();
  const id = newId("emailMessage");

  await db.insert(schema.emailMessage).values({
    id,
    organizationId: creds.organizationId,
    accountId,
    messageId: result.messageId,
    from: creds.emailAddress,
    to: { value: [{ address: input.to, name: "" }] },
    subject,
    bodyText: input.text ?? null,
    bodyHtml: input.html ?? null,
    direction: "outbound",
    contactId: input.contactId ?? null,
    campaignId: input.campaignId ?? null,
    seen: true,
    threadId: input.inReplyTo ?? null,
  });

  return result.messageId;
}

/** Listar mensajes de una cuenta */
export async function listMessages(
  organizationId: string,
  accountId: string,
  opts?: { limit?: number; offset?: number; direction?: string }
) {
  const db = getDb();
  const conditions = [
    scoped(schema.emailMessage.organizationId, organizationId),
    eq(schema.emailMessage.accountId, accountId),
  ];

  if (opts?.direction) {
    conditions.push(eq(schema.emailMessage.direction, opts.direction));
  }

  return db
    .select()
    .from(schema.emailMessage)
    .where(and(...conditions))
    .orderBy(desc(schema.emailMessage.createdAt))
    .limit(opts?.limit ?? 50)
    .offset(opts?.offset ?? 0);
}

/**
 * Buzón o archivados. Si alguien contesta una conversación archivada, vuelve al
 * buzón con sus correos anteriores; y no se repite en archivados.
 */
export async function listInbox(organizationId: string, accountId: string, opts: { limit: number; archived: boolean }) {
  const m = schema.emailMessage;
  const own = (extra: Parameters<typeof and>[0]) => scoped(m.organizationId, organizationId, and(eq(m.accountId, accountId), extra));
  const rows = await getDb().select().from(m).where(own(opts.archived ? isNotNull(m.archivedAt) : isNull(m.archivedAt))).orderBy(desc(m.createdAt)).limit(opts.limit);
  const keys = [...new Set(rows.flatMap((row) => [row.messageId, row.threadId]).filter((key): key is string => Boolean(key)))];
  if (keys.length === 0) return rows;
  const related = await getDb().select().from(m)
    .where(own(and(opts.archived ? isNull(m.archivedAt) : isNotNull(m.archivedAt), or(inArray(m.messageId, keys), inArray(m.threadId, keys))))).limit(opts.limit);
  if (!opts.archived) return [...rows, ...related];
  const live = new Set(related.flatMap((row) => [row.messageId, row.threadId]).filter(Boolean));
  return rows.filter((row) => !live.has(row.messageId) && !(row.threadId && live.has(row.threadId)));
}

/** Archiva o devuelve correos. `at` identifica lo archivado de una vez, para deshacerlo completo. */
export async function archiveMessages(organizationId: string, accountId: string, input: { archived: boolean; ids?: string[]; at?: Date }) {
  const m = schema.emailMessage;
  const at = new Date();
  const rows = await getDb().update(m).set({ archivedAt: input.archived ? at : null })
    .where(scoped(m.organizationId, organizationId, and(
      eq(m.accountId, accountId),
      input.archived ? isNull(m.archivedAt) : isNotNull(m.archivedAt),
      input.ids ? inArray(m.id, input.ids) : undefined,
      input.at ? eq(m.archivedAt, input.at) : undefined
    )))
    .returning({ id: m.id });
  return { count: rows.length, at: at.toISOString() };
}

const messageHash = (messageId: string) => createHash("sha256").update(messageId).digest("hex");

/**
 * Borra del CRM para siempre, y solo lo que ya estaba archivado o se eligió uno
 * por uno. Queda una huella sin contenido para que no se vuelva a descargar.
 */
export async function eraseMessages(organizationId: string, target: { accountId: string; ids?: string[] } | { id: string }): Promise<number> {
  const m = schema.emailMessage;
  return getDb().transaction(async (tx) => {
    const rows = await tx.delete(m).where(scoped(m.organizationId, organizationId, "id" in target ? eq(m.id, target.id) : and(
      eq(m.accountId, target.accountId), isNotNull(m.archivedAt), target.ids ? inArray(m.id, target.ids) : undefined,
      // Si contestaron, la conversación volvió al buzón completa: sus correos anteriores no se tocan.
      sql`not exists (select 1 from email_message live where live.organization_id = ${organizationId} and live.account_id = ${target.accountId} and live.archived_at is null
        and (live.message_id = ${m.threadId} or live.thread_id = ${m.messageId} or live.thread_id = ${m.threadId}))`
    ))).returning({ accountId: m.accountId, messageId: m.messageId, direction: m.direction });
    const inbound = rows.filter((row) => row.direction === "inbound");
    for (let at = 0; at < inbound.length; at += 500) {
      await tx.insert(schema.emailDeleted).values(inbound.slice(at, at + 500).map((row) => ({ organizationId, accountId: row.accountId, messageHash: messageHash(row.messageId) }))).onConflictDoNothing();
    }
    return rows.length;
  });
}

/** Obtener un mensaje */
export async function getMessage(organizationId: string, messageId: string) {
  const db = getDb();
  const [msg] = await db
    .select()
    .from(schema.emailMessage)
    .where(
      scoped(
        schema.emailMessage.organizationId,
        organizationId,
        eq(schema.emailMessage.id, messageId)
      )
    )
    .limit(1);

  return msg ?? null;
}
