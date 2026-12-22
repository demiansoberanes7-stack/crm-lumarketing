import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { open } from "node:fs/promises";
import type { ServiceAccount } from "./google-auth";
import { getGoogleAccessToken } from "./google-auth";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";
const CHUNK_BYTES = 8 * 1024 * 1024;

async function authHeader(account: ServiceAccount, scopes: readonly string[]): Promise<string> {
  return `Bearer ${await getGoogleAccessToken(account, scopes)}`;
}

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
  account: ServiceAccount;
  folderId: string;
  filePath: string;
  totalBytes: number;
  name: string;
}): Promise<{ id: string; webViewLink: string | null }> {
  const authorization = await authHeader(input.account, [DRIVE_SCOPE]);
  const init = await fetch(
    "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,webViewLink",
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
  if (!sessionUri || !/^https:\/\/www\.googleapis\.com\//.test(sessionUri)) {
    throw new Error("Google Drive no devolvió una URI de subida válida.");
  }

  for (let start = 0; start < input.totalBytes; start += CHUNK_BYTES) {
    const end = Math.min(start + CHUNK_BYTES, input.totalBytes) - 1;
    const chunk = await readSlice(input.filePath, start, end);
    const response = await fetch(sessionUri, {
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

/** Verifica el SHA-256 del archivo descargado desde Drive antes de marcarlo válido. */
export async function verifyDriveFile(input: {
  account: ServiceAccount;
  fileId: string;
  expectedSha256: string;
}): Promise<boolean> {
  const authorization = await authHeader(input.account, [DRIVE_SCOPE]);
  const response = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(input.fileId)}?alt=media`,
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
  account: ServiceAccount;
  folderId: string;
  retentionDays: number;
}): Promise<number> {
  const authorization = await authHeader(input.account, [DRIVE_SCOPE]);
  const cutoff = new Date(Date.now() - input.retentionDays * 86_400_000).toISOString();
  const query = `'${input.folderId.replace(/'/g, "")}' in parents and appProperties has { key='crmSaasBackup' and value='true' } and trashed = false and createdTime < '${cutoff}'`;
  const oldFiles: Array<{ id: string }> = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({ q: query, fields: "nextPageToken,files(id)", pageSize: "100" });
    if (pageToken) params.set("pageToken", pageToken);
    const list = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { authorization }, signal: AbortSignal.timeout(30_000),
    });
    if (!list.ok) throw new Error("No se pudo aplicar la retención en Google Drive.");
    const body = (await list.json().catch(() => null)) as { files?: Array<{ id: string }>; nextPageToken?: string } | null;
    oldFiles.push(...(body?.files ?? []));
    pageToken = body?.nextPageToken ?? "";
  } while (pageToken);
  let deleted = 0;
  for (const file of oldFiles) {
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}`, {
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
  account: ServiceAccount;
  spreadsheetId: string;
  row: Array<string | number>;
}): Promise<number | null> {
  const authorization = await authHeader(input.account, [SHEETS_SCOPE]);
  const response = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(input.spreadsheetId)}/values/Backups!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`,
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

export type DriveSetupCheck = {
  drive: boolean;
  folder: boolean;
  folderWritable: boolean;
  sheet: boolean;
  sheetWritable: boolean;
  backupsTab: boolean;
  detail: string;
};

/** Verifica cuenta de servicio, carpeta, hoja y pestaña `Backups` antes de guardar. */
export async function verifyDriveAccess(account: ServiceAccount, folderId: string, spreadsheetId: string): Promise<DriveSetupCheck> {
  const [driveAuth, sheetsAuth] = await Promise.all([
    authHeader(account, [DRIVE_SCOPE]),
    authHeader(account, [SHEETS_SCOPE]),
  ]);
  const [folderRes, sheetFileRes, sheetRes] = await Promise.all([
    fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,mimeType,capabilities(canAddChildren)`, {
      headers: { authorization: driveAuth }, signal: AbortSignal.timeout(20_000),
    }).catch(() => null),
    fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(spreadsheetId)}?fields=id,mimeType,capabilities(canEdit)`, {
      headers: { authorization: driveAuth }, signal: AbortSignal.timeout(20_000),
    }).catch(() => null),
    fetch(`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=spreadsheetId,sheets(properties(title))`, {
      headers: { authorization: sheetsAuth }, signal: AbortSignal.timeout(20_000),
    }).catch(() => null),
  ]);
  const folderBody = folderRes?.ok
    ? (await folderRes.json().catch(() => null)) as { mimeType?: string; capabilities?: { canAddChildren?: boolean } } | null
    : null;
  const sheetFileBody = sheetFileRes?.ok
    ? (await sheetFileRes.json().catch(() => null)) as { mimeType?: string; capabilities?: { canEdit?: boolean } } | null
    : null;
  const sheetBody = sheetRes?.ok
    ? (await sheetRes.json().catch(() => null)) as { spreadsheetId?: string; sheets?: Array<{ properties?: { title?: string } }> } | null
    : null;
  const folder = folderBody?.mimeType === "application/vnd.google-apps.folder";
  const folderWritable = folder && folderBody?.capabilities?.canAddChildren === true;
  const sheet = Boolean(sheetBody?.spreadsheetId);
  const sheetWritable = sheetFileBody?.mimeType === "application/vnd.google-apps.spreadsheet" && sheetFileBody?.capabilities?.canEdit === true;
  const backupsTab = Boolean(sheetBody?.sheets?.some((item) => item.properties?.title === "Backups"));
  const detail = !folderRes?.ok
    ? "No se pudo abrir la carpeta de Drive; compártela con el correo de la cuenta de servicio."
    : !folder
      ? "El ID indicado de Drive no es una carpeta."
      : !folderBody?.capabilities?.canAddChildren
        ? "La cuenta de servicio no tiene permiso para crear archivos dentro de la carpeta."
      : !sheetRes?.ok
        ? "No se pudo abrir la hoja de cálculo; compártela con el correo de la cuenta de servicio."
        : !sheetWritable
          ? "La cuenta de servicio no tiene permiso de edición sobre la hoja de cálculo."
        : !backupsTab
          ? "La hoja no tiene una pestaña llamada «Backups»."
          : "Drive, carpeta, hoja y pestaña Backups verificados.";
  return { drive: Boolean(folderRes?.ok && sheetFileRes?.ok), folder, folderWritable, sheet, sheetWritable, backupsTab, detail };
}

export async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}
