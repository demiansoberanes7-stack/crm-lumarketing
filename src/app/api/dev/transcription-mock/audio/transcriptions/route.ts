import { mockGuard } from "@/lib/dev-guard";

export const dynamic = "force-dynamic";

/** Mock local para el self-test de B4; nunca existe en producción. */
export async function POST(request: Request) {
  const guard = mockGuard();
  if (guard) return guard;
  const form = await request.formData();
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size > 16 * 1024 * 1024) {
    return Response.json({ error: "invalid_audio" }, { status: 422 });
  }
  return Response.json({ text: "Hola, me interesa conocer el precio de la propiedad." });
}
