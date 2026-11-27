import { readFile } from "node:fs/promises";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { propertyPhotoPath } from "@/lib/property-images";
import { resolveMediaFile } from "@/server/media-path";
import type { SesionAutorizacion } from "@/server/permisos/policy";
import { getProperty } from "./service";
import { listTagsForProperty } from "./tags";

function formatMoney(cents: number, currency: "MXN" | "USD"): string {
  const amount = cents / 100;
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(amount);
}

/**
 * Genera la ficha técnica PDF de una propiedad.
 * Regla de privacidad:
 * - Excluye datos de titulares/dueños, datos fiscales (RFC/CURP) y etiquetas internas.
 * - Solo incluye fotos JPG/PNG privadas de la propiedad.
 */
export async function generarFichaPdf(
  organizationId: string,
  session: SesionAutorizacion,
  propertyId: string,
  options?: { recordEvent?: boolean }
): Promise<{ ok: true; bytes: Uint8Array; filename: string } | { ok: false; status: number }> {
  const prop = await getProperty(organizationId, session, propertyId);
  if (!prop) return { ok: false, status: 404 };

  const commercialTags = await listTagsForProperty(organizationId, propertyId, false);

  const doc = await PDFDocument.create();
  const page = doc.addPage([595.28, 841.89]); // A4
  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await doc.embedFont(StandardFonts.Helvetica);

  let y = 790;
  const left = 48;

  page.drawText("LUMARK PROPIEDADES — FICHA TÉCNICA", {
    x: left,
    y,
    size: 16,
    font: fontBold,
    color: rgb(0.12, 0.23, 0.54),
  });
  y -= 24;

  page.drawText(`Clave: ${prop.code}  |  Tipo: ${prop.type.toUpperCase()}`, {
    x: left,
    y,
    size: 11,
    font: fontBold,
    color: rgb(0.15, 0.15, 0.15),
  });
  y -= 18;

  page.drawText(`Ubicación: ${prop.address}, ${prop.neighborhood}, ${prop.city}`, {
    x: left,
    y,
    size: 10.5,
    font: fontRegular,
    color: rgb(0.25, 0.25, 0.25),
  });
  y -= 22;

  // Ofertas comerciales activas / visibles
  for (const listing of prop.listings) {
    const label = listing.operation === "venta" ? "VENTA" : "RENTA";
    page.drawText(
      `• ${label}: ${formatMoney(listing.priceCents, listing.currency)} (${listing.status})`,
      {
        x: left,
        y,
        size: 11,
        font: fontBold,
        color: rgb(0.05, 0.45, 0.3),
      }
    );
    y -= 16;
  }
  y -= 8;

  const specs: string[] = [];
  if (prop.areaM2 !== null) specs.push(`Superficie: ${prop.areaM2} m²`);
  if (prop.bedrooms !== null) specs.push(`Recámaras: ${prop.bedrooms}`);
  if (prop.bathrooms !== null) specs.push(`Baños: ${prop.bathrooms}`);
  if (prop.parking !== null) specs.push(`Estacionamientos: ${prop.parking}`);
  if (specs.length > 0) {
    page.drawText(specs.join("   •   "), {
      x: left,
      y,
      size: 10,
      font: fontRegular,
      color: rgb(0.2, 0.2, 0.2),
    });
    y -= 20;
  }

  if (commercialTags.length > 0) {
    page.drawText(`Etiquetas: ${commercialTags.map((t) => t.name).join(", ")}`, {
      x: left,
      y,
      size: 9.5,
      font: fontRegular,
      color: rgb(0.35, 0.35, 0.35),
    });
    y -= 20;
  }

  if (prop.description) {
    page.drawText("Descripción:", { x: left, y, size: 10.5, font: fontBold });
    y -= 14;
    const lines = prop.description.slice(0, 600).match(/.{1,85}(\s|$)/g) ?? [prop.description];
    for (const line of lines.slice(0, 6)) {
      page.drawText(line.trim(), { x: left, y, size: 9.5, font: fontRegular });
      y -= 13;
    }
    y -= 10;
  }

  // Incrustar hasta 4 fotos JPG/PNG privadas
  let photoX = left;
  let photoY = Math.max(120, y - 160);
  for (const photo of prop.photos.slice(0, 4)) {
    const rel = propertyPhotoPath(prop.id, photo.id, photo.mimeType);
    const abs = resolveMediaFile(rel);
    if (!abs) continue;
    try {
      const imgBytes = await readFile(abs);
      const embedded =
        photo.mimeType === "image/png"
          ? await doc.embedPng(imgBytes)
          : await doc.embedJpg(imgBytes);
      page.drawImage(embedded, {
        x: photoX,
        y: photoY,
        width: 235,
        height: 145,
      });
      if (photoX === left) {
        photoX = left + 255;
      } else {
        photoX = left;
        photoY -= 160;
      }
    } catch {
      // Si falta un archivo físico, continuar con el resto de la ficha
    }
  }

  const bytes = await doc.save();

  if (options?.recordEvent !== false) {
    const db = getDb();
    await db.insert(schema.fichaPdfEvento).values({
      id: newId("fichaPdfEvento"),
      organizationId,
      propertyId,
      actorUserId: session.userId,
      action: "descargada",
    });
  }

  const safeCode = prop.code.replace(/[^a-zA-Z0-9_-]/g, "_");
  return { ok: true, bytes, filename: `ficha-${safeCode}.pdf` };
}
