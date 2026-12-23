import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";
import { nanoid } from "nanoid";
import { withAdmin } from "@/lib/api";
import { getBusinessSettings, saveBusinessSettings } from "@/server/business-settings";
import { writeOptimizedWebp } from "@/server/media-optimization";

export const dynamic = "force-dynamic";

const MEDIA_DIR = process.env.MEDIA_DIR ?? "/data/media";

export const POST = withAdmin(async (session, req: Request) => {
  const contentType = req.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return Response.json({ error: { code: "invalid_type", message: "Se esperaba multipart/form-data" } }, { status: 422 });
  }
  const declaredLength = Number(req.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > 5 * 1024 * 1024 + 512 * 1024) {
    return Response.json({ error: { code: "file_too_large", message: "El logo no puede superar los 5 MB." } }, { status: 413 });
  }

  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ error: { code: "missing_file", message: "Archivo no proporcionado" } }, { status: 422 });
  }

  const mime = file.type;
  if (mime !== "image/png" && mime !== "image/jpeg" && mime !== "image/svg+xml") {
    return Response.json({ error: { code: "invalid_type", message: "Formato no soportado. Usa PNG, JPG o SVG." } }, { status: 422 });
  }
  if (file.size > 5 * 1024 * 1024) {
    return Response.json({ error: { code: "file_too_large", message: "El logo no puede superar los 5 MB." } }, { status: 422 });
  }

  const orgDir = join(MEDIA_DIR, session.organizationId);
  if (!existsSync(orgDir)) mkdirSync(orgDir, { recursive: true });

  const ext = mime === "image/png" ? "png" : mime === "image/svg+xml" ? "svg" : "jpg";
  // Una URL distinta evita que navegador/CDN reutilicen el logo anterior.
  const filename = `logo-${nanoid(12)}.${ext}`;
  const filePath = join(orgDir, filename);

  const buffer = Buffer.from(await file.arrayBuffer());
  writeFileSync(filePath, buffer);
  await writeOptimizedWebp(session.organizationId, filename, buffer, mime);

  const logoUrl = `/api/media/public/${session.organizationId}/${filename}`;
  const current = await getBusinessSettings(session.organizationId);
  await saveBusinessSettings(session.organizationId, { ...current, logoUrl });

  return Response.json({ ok: true, logoUrl });
});
