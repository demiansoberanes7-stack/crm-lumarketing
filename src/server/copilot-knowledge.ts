import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { KNOWLEDGE_MAX_FILES, type KnowledgeDocument } from "@/lib/copilot-knowledge";
import { mediaRootDir } from "@/server/media-path";

/**
 * Los documentos viven en la carpeta privada del negocio (`copilot/`), fuera de
 * lo que sirve la ruta pública de medios. El nombre original va dentro del
 * archivo, en la primera línea: en disco solo hay ids generados aquí.
 */
const ID = /^kd_[a-f0-9]{16}$/;
const ORGANIZATION = /^[A-Za-z0-9][\w-]{0,63}$/;

export class KnowledgeLimitError extends Error {}

function folder(organizationId: string): string {
  if (!ORGANIZATION.test(organizationId)) throw new Error("Negocio inválido");
  return resolve(mediaRootDir(), organizationId, "copilot");
}

async function ids(organizationId: string): Promise<string[]> {
  const names = await readdir(folder(organizationId)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [] as string[];
    throw error;
  });
  return names.filter((name) => ID.test(name)).sort();
}

async function read(organizationId: string, id: string) {
  const path = resolve(folder(organizationId), id);
  const [raw, info] = await Promise.all([readFile(path, "utf8"), stat(path)]);
  const cut = raw.indexOf("\n");
  return { id, name: raw.slice(0, cut), content: raw.slice(cut + 1), updatedAt: info.mtime.toISOString() };
}

export async function readKnowledge(organizationId: string) {
  const documents = await Promise.all((await ids(organizationId)).map((id) => read(organizationId, id).catch(() => null)));
  return documents.filter((document) => document !== null);
}

export async function listKnowledge(organizationId: string): Promise<KnowledgeDocument[]> {
  return (await readKnowledge(organizationId))
    .map(({ id, name, content, updatedAt }) => ({ id, name, bytes: Buffer.byteLength(content), updatedAt }))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** El mismo nombre reemplaza al anterior: así se actualiza un documento. */
export async function saveKnowledge(organizationId: string, name: string, content: string): Promise<void> {
  const current = await listKnowledge(organizationId);
  const same = current.find((document) => document.name === name);
  if (!same && current.length >= KNOWLEDGE_MAX_FILES) throw new KnowledgeLimitError();
  const dir = folder(organizationId);
  await mkdir(dir, { recursive: true });
  const id = same?.id ?? `kd_${randomBytes(8).toString("hex")}`;
  const temporary = resolve(dir, `tmp-${randomBytes(8).toString("hex")}`);
  await writeFile(temporary, `${name}\n${content}`, "utf8");
  await rename(temporary, resolve(dir, id));
}

export async function deleteKnowledge(organizationId: string, id: string): Promise<boolean> {
  if (!(await ids(organizationId)).includes(id)) return false;
  await rm(resolve(folder(organizationId), id), { force: true });
  return true;
}
