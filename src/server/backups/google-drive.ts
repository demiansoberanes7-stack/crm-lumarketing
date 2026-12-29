import { providerFetch } from "@/server/providers/fetch";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { open } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { getEnv } from "@/lib/env";
import { getGoogleAccessToken, type DriveCredential } from "./google-auth";

const CHUNK_BYTES = 8 * 1024 * 1024;

const FOLDER_MIME = "application/vnd.google-apps.folder";
const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
const MANIFEST_HEADER = [
  "Respaldo", "Fecha (UTC)", "Tipo", "Estado", "SHA-256 original", "SHA-256 cifrado",
  "Bytes original", "Bytes cifrado", "Archivo en Drive", "Cifrado",
];

async function authHeader(credential: DriveCredential): Promise<string> {
  return `Bearer ${await getGoogleAccessToken(credential)}`;
}

const driveUrl = (path: string) => `${getEnv().GOOGLE_DRIVE_BASE_URL}${path}`;
const sheetsUrl = (path: string) => `${getEnv().GOOGLE_SHEETS_BASE_URL}/v4/spreadsheets${path}`;

async function readSlice(path: string, start: number, end: number): Promise<Buffer> {
  const handle = await open(path, "r");
  try {
    const length = end - start + 1;
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, start);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/** Subida resumible por bloques: memoria acotada incluso con dumps grandes. */
export async function uploadEncryptedToDrive(input: {
  credential: DriveCredential;
  folderId: string;
  filePath: string;
  totalBytes: number;
  name: string;
}): Promise<{ id: string; webViewLink: string | null }> {
  const authorization = await authHeader(input.credential);
  const init = await providerFetch("google_drive", 
    driveUrl("/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink"),
    {
      method: "POST",
      headers: {
        authorization,
        "content-type": "application/json; charset=UTF-8",
        "x-upload-content-type": "application/octet-stream",
        "x-upload-content-length": String(input.totalBytes),
      },
      body: JSON.stringify({
        name: input.name,
        parents: [input.folderId],
        description: "Respaldo cifrado AES-256-GCM generado por el CRM.",
        appProperties: { crmSaasBackup: "true" },
      }),
      signal: AbortSignal.timeout(30_000),
    }
  );
  if (!init.ok) throw new Error("No se pudo iniciar la subida a Google Drive.");
  const sessionUri = init.headers.get("location");
  if (!sessionUri || new URL(sessionUri).origin !== new URL(getEnv().GOOGLE_DRIVE_BASE_URL).origin) {
    throw new Error("Google Drive no devolvió una URI de subida válida.");
  }

  for (let start = 0; start < input.totalBytes; start += CHUNK_BYTES) {
    const end = Math.min(start + CHUNK_BYTES, input.totalBytes) - 1;
    const chunk = await readSlice(input.filePath, start, end);
    const response = await providerFetch("google_drive", sessionUri, {
      method: "PUT",
      headers: {
        authorization,
        "content-type": "application/octet-stream",
        "content-range": `bytes ${start}-${end}/${input.totalBytes}`,
      },
      body: new Uint8Array(chunk),
      signal: AbortSignal.timeout(300_000),
    });
    const complete = response.status === 200 || response.status === 201;
    const resumable = response.status === 308;
    if (!complete && !resumable) throw new Error("Falló un bloque de la subida a Google Drive.");
    if (complete) {
      const body = (await response.json().catch(() => null)) as { id?: string; webViewLink?: string } | null;
      if (!body?.id) throw new Error("Google Drive no confirmó el archivo subido.");
      return { id: body.id, webViewLink: body.webViewLink ?? null };
    }
  }
  throw new Error("La subida a Google Drive terminó sin confirmar el archivo.");
}

export async function downloadDriveFile(
  credential: DriveCredential,
  fileId: string,
  destination: string
): Promise<void> {
  const response = await providerFetch("google_drive", driveUrl(`/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`), {
    headers: { authorization: await authHeader(credential) },
    signal: AbortSignal.timeout(300_000),
  });
  if (!response.ok || !response.body) throw new Error("No se pudo descargar el respaldo desde Drive.");
  await pipeline(Readable.fromWeb(response.body as ReadableStream), createWriteStream(destination));
}

/** Verifica el SHA-256 del archivo descargado desde Drive antes de marcarlo válido. */
export async function verifyDriveFile(input: {
  credential: DriveCredential;
  fileId: string;
  expectedSha256: string;
}): Promise<boolean> {
  const authorization = await authHeader(input.credential);
  const response = await providerFetch("google_drive", 
    driveUrl(`/drive/v3/files/${encodeURIComponent(input.fileId)}?alt=media`),
    { headers: { authorization }, signal: AbortSignal.timeout(300_000) }
  );
  if (!response.ok || !response.body) return false;
  const hash = createHash("sha256");
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) hash.update(value);
  }
  return hash.digest("hex") === input.expectedSha256;
}

/** Purga respaldos de Drive más antiguos que la retención acordada. */
export async function pruneOldDriveBackups(input: {
  credential: DriveCredential;
  folderId: string;
  retentionDays: number;
}): Promise<number> {
  const authorization = await authHeader(input.credential);
  const cutoff = new Date(Date.now() - input.retentionDays * 86_400_000).toISOString();
  const query = `'${input.folderId.replace(/'/g, "")}' in parents and appProperties has { key='crmSaasBackup' and value='true' } and trashed = false and createdTime < '${cutoff}'`;
  const oldFiles: Array<{ id: string }> = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({ q: query, fields: "nextPageToken,files(id)", pageSize: "100" });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await providerFetch("google_drive", driveUrl(`/drive/v3/files?${params}`), {
      headers: { authorization }, signal: AbortSignal.timeout(30_000),
    });
    if (!list.ok) throw new Error("No se pudo aplicar la retención en Google Drive.");
    const body = (await list.json().catch(() => null)) as { files?: Array<{ id: string }>; nextPageToken?: string } | null;
    oldFiles.push(...(body?.files ?? []));
    pageToken = body?.nextPageToken ?? "";
  } while (pageToken);
  let deleted = 0;
  for (const file of oldFiles) {
    const res = await providerFetch("google_drive", driveUrl(`/drive/v3/files/${encodeURIComponent(file.id)}`), {
      method: "DELETE",
      headers: { authorization },
      signal: AbortSignal.timeout(30_000),
    });
    if (res.ok || res.status === 404) deleted += 1;
  }
  return deleted;
}

/** Manifiesto en Google Sheets: solo metadatos, nunca el contenido del respaldo. */
export async function appendBackupManifest(input: {
  credential: DriveCredential;
  spreadsheetId: string;
  row: Array<string | number>;
}): Promise<number | null> {
  const authorization = await authHeader(input.credential);
  const response = await providerFetch("google_drive", 
    sheetsUrl(`/${encodeURIComponent(input.spreadsheetId)}/values/Backups!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`),
    {
      method: "POST",
      headers: { authorization, "content-type": "application/json" },
      body: JSON.stringify({ values: [input.row] }),
      signal: AbortSignal.timeout(30_000),
    }
  );
  if (!response.ok) return null;
  const body = (await response.json().catch(() => null)) as { updates?: { updatedRange?: string } } | null;
  const range = body?.updates?.updatedRange;
  const match = range?.match(/(\d+)$/);
  return match ? Number(match[1]) : null;
}

export type DriveSetupCheck = { folder: boolean; sheet: boolean; detail: string };

/** Comprueba que la carpeta y la hoja sigan ahí y se puedan escribir. */
export async function verifyDriveAccess(
  credential: DriveCredential,
  folderId: string,
  spreadsheetId: string
): Promise<DriveSetupCheck> {
  const authorization = await authHeader(credential);
  const usable = async (id: string, mimeType: string): Promise<boolean> => {
    if (!id) return false;
    const response = await providerFetch("google_drive", 
      driveUrl(`/drive/v3/files/${encodeURIComponent(id)}?fields=mimeType,trashed,capabilities(canEdit)`),
      { headers: { authorization }, signal: AbortSignal.timeout(20_000) }
    );
    if (response.status === 404) return false;
    if (!response.ok) throw new Error("Google Drive no respondió a la comprobación. Intenta de nuevo.");
    const file = (await response.json()) as { mimeType?: string; trashed?: boolean; capabilities?: { canEdit?: boolean } };
    return file.mimeType === mimeType && !file.trashed && file.capabilities?.canEdit === true;
  };
  const [folder, sheet] = await Promise.all([usable(folderId, FOLDER_MIME), usable(spreadsheetId, SHEET_MIME)]);
  const detail = !folder
    ? "La carpeta de respaldos ya no está en tu Drive. Vuelve a conectar la cuenta para crearla."
    : !sheet
      ? "La hoja de respaldos ya no está en tu Drive. Vuelve a conectar la cuenta para crearla."
      : "La carpeta y la hoja de respaldos funcionan.";
  return { folder, sheet, detail };
}

async function createDriveFile(authorization: string, metadata: Record<string, unknown>): Promise<string> {
  const response = await providerFetch("google_drive", driveUrl("/drive/v3/files?fields=id"), {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify(metadata),
    signal: AbortSignal.timeout(30_000),
  });
  const body = (await response.json().catch(() => null)) as { id?: string } | null;
  if (!response.ok || !body?.id) {
    throw new Error("No se pudo crear la carpeta de respaldos. Revisa que la API de Google Drive esté habilitada.");
  }
  return body.id;
}

/**
 * Deja lista la carpeta y la hoja con la pestaña «Backups». Reutiliza las que ya
 * existan para que reconectar la misma cuenta no reparta las copias en dos sitios.
 */
export async function ensureBackupDestination(
  credential: DriveCredential,
  current: { folderId: string; spreadsheetId: string }
): Promise<{ folderId: string; spreadsheetId: string }> {
  const authorization = await authHeader(credential);
  const existing = await verifyDriveAccess(credential, current.folderId, current.spreadsheetId);
  const folderId = existing.folder
    ? current.folderId
    : await createDriveFile(authorization, { name: "Respaldos del CRM", mimeType: FOLDER_MIME });
  if (existing.sheet) return { folderId, spreadsheetId: current.spreadsheetId };

  const spreadsheetId = await createDriveFile(authorization, {
    name: "Registro de respaldos del CRM",
    mimeType: SHEET_MIME,
    parents: [folderId],
  });
  const sheetsUnavailable = "No se pudo preparar la hoja de respaldos. Revisa que la API de Google Sheets esté habilitada.";
  const added = await providerFetch("google_drive", sheetsUrl(`/${encodeURIComponent(spreadsheetId)}:batchUpdate`), {
    method: "POST",
    headers: { authorization, "content-type": "application/json" },
    body: JSON.stringify({ requests: [{ addSheet: { properties: { title: "Backups", index: 0 } } }] }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!added.ok) throw new Error(sheetsUnavailable);
  if ((await appendBackupManifest({ credential, spreadsheetId, row: MANIFEST_HEADER })) === null) {
    throw new Error(sheetsUnavailable);
  }
  return { folderId, spreadsheetId };
}
