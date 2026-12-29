import { z } from "zod";

export const EXPERIENCE = ["Sin experiencia", "Menos de 1 año", "De 1 a 3 años", "Más de 3 años"] as const;

const clean = (value: string) => value.replace(/[\u0000-\u0008\u000b-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, "").trim();
const text = (max: number) => z.string().max(max * 2).transform(clean).pipe(z.string().max(max));

/** Lo que manda cualquiera que quiere ser asesor: lista cerrada y todo con tope. */
export const applicationSchema = z.object({
  requestId: z.string().uuid(),
  name: text(120).pipe(z.string().min(2, "Escribe tu nombre")),
  phone: text(32).pipe(z.string().refine((value) => /^\+?[\d\s().-]+$/.test(value) && /^\d{10,15}$/.test(value.replace(/\D/g, "")), "Escribe tu teléfono con 10 dígitos")),
  email: z.string().trim().toLowerCase().max(160).email("Revisa tu correo"),
  zone: text(120).default(""),
  experience: z.union([z.literal(""), z.enum(EXPERIENCE)]).default(""),
  message: text(1000).default(""),
  consent: z.literal(true, { error: "Falta tu autorización" }),
  /** Trampa para robots: una persona no la ve. */
  website: z.string().max(500).default(""),
});
export type AdvisorApplicationInput = z.infer<typeof applicationSchema>;

export type AdvisorApplicationDto = {
  id: string; name: string; phone: string; email: string; zone: string | null; experience: string | null; message: string | null; createdAt: string;
};
