import { sniffProductImage } from "@/lib/product-images";

export const PROPERTY_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const PROPERTY_PHOTO_MAX_COUNT = 4;
export const PROPERTY_PHOTO_MIMES = ["image/jpeg", "image/png"] as const;
export type PropertyPhotoMime = (typeof PROPERTY_PHOTO_MIMES)[number];

export type PropertyPhotoRejection = {
  code: "too_large" | "not_an_image" | "limit_reached";
  message: string;
};

export function isPropertyPhotoMime(value: string): value is PropertyPhotoMime {
  return (PROPERTY_PHOTO_MIMES as readonly string[]).includes(value);
}

export function checkPropertyPhotoUpload(
  bytes: Uint8Array,
  existingCount: number
):
  | { ok: true; mime: PropertyPhotoMime; width: number | null; height: number | null }
  | { ok: false; rejection: PropertyPhotoRejection } {
  if (bytes.length === 0) {
    return { ok: false, rejection: { code: "not_an_image", message: "El archivo está vacío." } };
  }
  if (bytes.length > PROPERTY_PHOTO_MAX_BYTES) {
    return {
      ok: false,
      rejection: { code: "too_large", message: "La foto no puede superar 10 MiB." },
    };
  }
  const sniffed = sniffProductImage(bytes);
  if (!sniffed || !isPropertyPhotoMime(sniffed.mime)) {
    return {
      ok: false,
      rejection: { code: "not_an_image", message: "Solo se aceptan imágenes JPG o PNG." },
    };
  }
  if (existingCount >= PROPERTY_PHOTO_MAX_COUNT) {
    return {
      ok: false,
      rejection: {
        code: "limit_reached",
        message: "Esta propiedad ya tiene cuatro fotos, que es el máximo.",
      },
    };
  }
  return { ok: true, mime: sniffed.mime, width: sniffed.width, height: sniffed.height };
}

export function propertyPhotoPath(propertyId: string, photoId: string, mime: PropertyPhotoMime) {
  const extension = mime === "image/png" ? "png" : "jpg";
  return `properties/${propertyId}/${photoId}.${extension}`;
}

export function propertyPhotoUrl(photoId: string) {
  return `/api/fotos/${encodeURIComponent(photoId)}/contenido`;
}

export function normalizePropertyPhotoAltText(value: string | null | undefined): string | null {
  const normalized = (value ?? "").replace(/\s+/g, " ").trim().slice(0, 255);
  return normalized.length ? normalized : null;
}
