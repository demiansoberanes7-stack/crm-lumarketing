import { apiError, withOwner } from "@/lib/api";
import { publicMessage } from "@/lib/public-error";
import { activateZernioSignature, zernioSignatureStatus } from "@/server/zernio/signature";

export const dynamic = "force-dynamic";

/** Qué canales de Zernio verifican la firma de sus entregas. */
export const GET = withOwner(async (session) =>
  Response.json({ channels: await zernioSignatureStatus(session.organizationId) })
);

/** Genera la clave y la registra en Zernio y en el CRM. El secreto no sale. */
export const POST = withOwner(async (session) => {
  const status = await zernioSignatureStatus(session.organizationId);
  if (status.length === 0) {
    return apiError(409, "not_connected", "No hay ningún canal conectado por Zernio en este negocio");
  }
  try {
    const { channels, rejected } = await activateZernioSignature(session.organizationId);
    return Response.json({ ok: rejected.length === 0, channels, rejected });
  } catch (err) {
    return apiError(502, "zernio_failed", publicMessage(err, "Zernio no aceptó la nueva clave. Tus mensajes siguen entrando como antes."));
  }
});
