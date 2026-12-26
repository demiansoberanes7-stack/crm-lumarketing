import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { fillText, MARKER, WORD_TEMPLATE_ID, WORD_TEMPLATE_MAX, WORD_TEMPLATE_MAX_FIELDS, wordFieldsIn, type WordTemplate } from "@/lib/contract-word";
import { mediaRootDir } from "@/server/media-path";

/**
 * Las plantillas viven en la carpeta privada del negocio (`contratos/`), fuera
 * de lo que sirve la ruta pública de medios. El nombre va en un archivo aparte
 * junto al .docx: en disco solo hay ids generados aquí.
 */
const ORGANIZATION = /^[A-Za-z0-9][\w-]{0,63}$/;
/** Un .docx es un zip: sin tope, uno de pocos KB podría llenar la memoria. */
const MAX_UNZIPPED = 40_000_000;
const MAX_ENTRIES = 500;
const TEXT_PART = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

export class WordTemplateError extends Error {
  constructor(readonly code: "invalid" | "macros" | "too_large" | "no_fields" | "too_many_fields" | "limit", message: string) { super(message); }
}

type Parts = Record<string, Uint8Array>;

export function openWord(bytes: Uint8Array): Parts {
  let total = 0;
  let entries = 0;
  let parts: Parts;
  try {
    parts = unzipSync(bytes, {
      filter: (file) => {
        total += file.originalSize;
        entries += 1;
        if (total > MAX_UNZIPPED || entries > MAX_ENTRIES) throw new WordTemplateError("too_large", "El documento es demasiado pesado por dentro. Quita imágenes grandes y vuelve a guardarlo.");
        return true;
      },
    });
  } catch (error) {
    if (error instanceof WordTemplateError) throw error;
    throw new WordTemplateError("invalid", "No se pudo abrir. Guárdalo en Word como «Documento de Word (.docx)», sin contraseña.");
  }
  if (!parts["word/document.xml"] || !parts["[Content_Types].xml"]) throw new WordTemplateError("invalid", "El archivo no es un documento de Word (.docx).");
  if (Object.keys(parts).some((name) => /vbaProject|\.bin$/i.test(name) && !/printerSettings/i.test(name))) {
    throw new WordTemplateError("macros", "El documento trae macros u objetos incrustados. Guárdalo como .docx normal, sin ellos.");
  }
  return parts;
}

const decode = (value: string) => value
  .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
  .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const encode = (value: string) => value
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const PARAGRAPH = /<w:p(?:\s[^>]*)?(?<!\/)>(?:(?!<w:p[\s>])[\s\S])*?<\/w:p>/g;
const TEXT = /<w:t(?:\s[^>]*)?(?<!\/)>([\s\S]*?)<\/w:t>/g;

function plainText(xml: string): string {
  return [...xml.matchAll(PARAGRAPH)]
    .map(([paragraph]) => decode([...paragraph.replace(/<w:tab\/>/g, "<w:t> </w:t>").matchAll(TEXT)].map((match) => match[1]).join("")))
    .join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** Línea nueva dentro del mismo párrafo, que es como Word la entiende. */
const textXml = (value: string) => value.split(/\r?\n/).map((line) => `<w:t xml:space="preserve">${encode(line)}</w:t>`).join("<w:br/>");

/**
 * Word parte un mismo {{DATO}} en varios trozos al corregir o revisar ortografía.
 * El valor se escribe en el primero, con su letra y tamaño, y los demás se vacían.
 */
export function fillXml(xml: string, values: Record<string, string>): string {
  return xml.replace(PARAGRAPH, (paragraph) => {
    const pieces = [...paragraph.matchAll(TEXT)].map((match) => ({ at: match.index, length: match[0].length, text: decode(match[1]!) }));
    const joined = pieces.map((piece) => piece.text).join("");
    const markers = [...joined.matchAll(MARKER)].map((match) => ({ from: match.index, to: match.index + match[0].length, value: fillText(match[0], values) }));
    if (!markers.length) return paragraph;
    let start = 0;
    const rewritten = pieces.map((piece) => {
      const from = start;
      const to = (start += piece.text.length);
      let output = "";
      let cursor = from;
      for (const marker of markers) {
        if (marker.to <= from || marker.from >= to) continue;
        if (marker.from >= from) output += joined.slice(cursor, marker.from) + marker.value;
        cursor = Math.min(marker.to, to);
      }
      return output + joined.slice(cursor, to);
    });
    let result = "";
    let last = 0;
    pieces.forEach((piece, index) => {
      result += paragraph.slice(last, piece.at) + textXml(rewritten[index]!);
      last = piece.at + piece.length;
    });
    return result + paragraph.slice(last);
  });
}

function describe(parts: Parts): { text: string; fields: WordTemplate["fields"] } {
  const names = Object.keys(parts).filter((name) => TEXT_PART.test(name)).sort((a, b) => Number(b.includes("document")) - Number(a.includes("document")));
  const text = plainText(strFromU8(parts["word/document.xml"]!));
  return { text, fields: wordFieldsIn(names.map((name) => plainText(strFromU8(parts[name]!))).join("\n")) };
}

export function fillWord(bytes: Uint8Array, values: Record<string, string>): Uint8Array {
  const parts = openWord(bytes);
  for (const name of Object.keys(parts)) {
    if (TEXT_PART.test(name)) parts[name] = strToU8(fillXml(strFromU8(parts[name]!), values));
  }
  return zipSync(parts, { level: 6 });
}

function folder(organizationId: string): string {
  if (!ORGANIZATION.test(organizationId)) throw new Error("Negocio inválido");
  return resolve(mediaRootDir(), organizationId, "contratos");
}

async function ids(organizationId: string): Promise<string[]> {
  const names = await readdir(folder(organizationId)).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [] as string[];
    throw error;
  });
  return names.filter((name) => WORD_TEMPLATE_ID.test(name)).sort();
}

export async function listWordTemplates(organizationId: string): Promise<WordTemplate[]> {
  const dir = folder(organizationId);
  const found = await Promise.all((await ids(organizationId)).map(async (id): Promise<WordTemplate | null> => {
    try {
      const [bytes, name, info] = await Promise.all([readFile(resolve(dir, id)), readFile(resolve(dir, `${id}.txt`), "utf8"), stat(resolve(dir, id))]);
      return { id, name, updatedAt: info.mtime.toISOString(), ...describe(openWord(bytes)) };
    } catch {
      return null; // Una plantilla dañada no esconde las demás.
    }
  }));
  return found.filter((template) => template !== null).sort((a, b) => a.name.localeCompare(b.name, "es"));
}

/** El mismo nombre reemplaza a la anterior y conserva los contratos guardados con ella. */
export async function saveWordTemplate(organizationId: string, name: string, bytes: Uint8Array): Promise<void> {
  const { fields } = describe(openWord(bytes));
  if (!fields.length) throw new WordTemplateError("no_fields", "El documento no tiene datos marcados. Escribe, por ejemplo, {{COMPRADOR}} donde va el nombre del cliente.");
  if (fields.length > WORD_TEMPLATE_MAX_FIELDS) throw new WordTemplateError("too_many_fields", `El documento tiene más de ${WORD_TEMPLATE_MAX_FIELDS} datos distintos.`);
  const dir = folder(organizationId);
  const current = await ids(organizationId);
  const names = await Promise.all(current.map((id) => readFile(resolve(dir, `${id}.txt`), "utf8").catch(() => "")));
  const same = current[names.indexOf(name)];
  if (!same && current.length >= WORD_TEMPLATE_MAX) throw new WordTemplateError("limit", `Ya hay ${WORD_TEMPLATE_MAX} contratos cargados. Elimina uno para cargar otro.`);
  await mkdir(dir, { recursive: true });
  const id = same ?? `ct_${randomBytes(8).toString("hex")}`;
  const temporary = resolve(dir, `tmp-${randomBytes(8).toString("hex")}`);
  await writeFile(resolve(dir, `${id}.txt`), name, "utf8");
  await writeFile(temporary, bytes);
  await rename(temporary, resolve(dir, id));
}

export async function readWordTemplate(organizationId: string, id: string): Promise<Uint8Array | null> {
  if (!(await ids(organizationId)).includes(id)) return null;
  return readFile(resolve(folder(organizationId), id));
}

export async function deleteWordTemplate(organizationId: string, id: string): Promise<boolean> {
  if (!(await ids(organizationId)).includes(id)) return false;
  await rm(resolve(folder(organizationId), id), { force: true });
  await rm(resolve(folder(organizationId), `${id}.txt`), { force: true });
  return true;
}
