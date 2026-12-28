import { z } from "zod";
import { isGoogleMapsUrl, parseGoogleMapsLocationUrl } from "@/lib/google-maps-location";

export const SUBMISSION_KINDS = ["Casa", "Departamento", "Terreno", "Local comercial", "Oficina", "Bodega", "Nave industrial", "Hectáreas"] as const;
export const SUBMISSION_OPERATIONS = ["Venta", "Renta"] as const;
export const SUBMISSION_MAX_PHOTOS = 10;
/** Todas las fotos juntas. El formulario las reduce antes de mandarlas; esto detiene a quien no lo use. */
export const SUBMISSION_MAX_BYTES = 30 * 1024 * 1024;

const clean = (value: string) => value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
const text = (max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().max(max));
const count = z.string().trim().regex(/^\d{0,3}(\.5)?$/, "Escribe solo el número");
const meters = z.string().trim().regex(/^(\d{1,8}(\.\d{1,2})?)?$/, "Escribe solo el número");

/** El teléfono comparte el enlace con el nombre del lugar delante: se queda solo el enlace. */
const mapsLink = text(1000).transform((value) => value.split(/\s+/).find(isGoogleMapsUrl) ?? value)
  .pipe(z.string().refine((value) => value === "" || isGoogleMapsUrl(value), "Pega el enlace de Google Maps, o déjalo vacío"));

/** Lo que puede mandar cualquiera, sin cuenta: lista cerrada y todo con tope. */
export const submissionSchema = z.object({
  requestId: z.string().uuid(),
  kind: z.enum(SUBMISSION_KINDS, { error: "Elige qué propiedad es" }),
  operation: z.enum(SUBMISSION_OPERATIONS, { error: "Elige venta o renta" }),
  price: z.coerce.number({ error: "Escribe el precio" }).positive("Escribe el precio").max(100_000_000_000, "Revisa el precio"),
  currency: z.enum(["MXN", "USD"]).default("MXN"),
  city: text(80).pipe(z.string().min(2, "Escribe la ciudad")),
  neighborhood: text(120).default(""),
  street: text(160).default(""),
  mapsUrl: mapsLink.default(""),
  bedrooms: count.default(""),
  bathrooms: count.default(""),
  parking: count.default(""),
  built: meters.default(""),
  land: meters.default(""),
  description: text(1500).default(""),
  name: text(120).pipe(z.string().min(2, "Escribe tu nombre")),
  phone: text(32).pipe(z.string().refine((value) => /^\+?[\d\s().-]+$/.test(value) && /^\d{10,15}$/.test(value.replace(/\D/g, "")), "Escribe tu teléfono con 10 dígitos")),
  email: z.union([z.literal(""), z.string().trim().max(160).email("Revisa tu correo")]).default(""),
  consent: z.literal("si", { error: "Falta tu autorización" }),
});
export type Submission = z.infer<typeof submissionSchema>;

export function submissionTitle(input: Pick<Submission, "kind" | "operation" | "city" | "neighborhood">): string {
  return `${input.kind} en ${input.operation.toLowerCase()} en ${[input.neighborhood, input.city].filter(Boolean).join(", ")}`.slice(0, 160);
}

/** Con los mismos nombres que usa la ficha del Inventario. El dueño y su teléfono no van aquí: se guardan aparte. */
export function submissionCharacteristics(input: Submission): Record<string, string> {
  const point = parseGoogleMapsLocationUrl(input.mapsUrl);
  const entries: [string, string][] = [
    ["Subtipo", input.kind], ["Operación", input.operation], ["Ciudad", input.city], ["Colonia", input.neighborhood],
    ["Ubicación", [input.neighborhood, input.city].filter(Boolean).join(", ")], ["Calle", input.street],
    ["Recámaras", input.bedrooms], ["Baños", input.bathrooms], ["Autos", input.parking],
    ["Superficie de construcción", input.built], ["Superficie de terreno", input.land],
    // Para ubicarla en el Inventario; la página pública no los muestra.
    ["_enlaceGoogleMaps", input.mapsUrl], ["Latitud", point?.latitude ?? ""], ["Longitud", point?.longitude ?? ""],
  ];
  return Object.fromEntries(entries.filter(([, value]) => value));
}

export type SubmissionDto = {
  id: string;
  status: "pendiente" | "aprobada";
  productId: string | null;
  title: string;
  priceCents: number;
  currency: string;
  location: string;
  /** Enlace de Google Maps, si lo mandó. */
  mapsUrl: string | null;
  photos: string[];
  description: string;
  sender: { name: string | null; phone: string | null; email: string | null };
  createdAt: string;
};
