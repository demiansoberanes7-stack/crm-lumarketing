import { z } from "zod";
import { parseClock, parseDay } from "@/lib/time/slots";

/** Lo que se espera después de la hora fijada antes de preguntar en qué terminó. */
export const FOLLOW_UP_AFTER_MINUTES = 10;
/** Parámetro con el que un aviso abre la ventana en su cita o tarea. */
export const FOLLOW_UP_PARAM = "seguimiento";
/** Se emite al guardar un resultado, para que la pantalla de atrás se actualice. */
export const FOLLOW_UP_SAVED = "crm:seguimiento";

export type FollowUpKind = "cita" | "tarea";
export type FollowUpResult = "hecha" | "concluida" | "no_realizada";

export type FollowUp = {
  kind: FollowUpKind;
  id: string;
  title: string;
  /** Contacto o proyecto: con quién o de qué es. */
  detail: string | null;
  /** Momento a partir del cual está vencida. */
  at: string;
  /** Fecha y hora con las que quedó, en palabras. */
  when: string;
  /** Hora de inicio actual; `null` = solo tiene día. */
  time: string | null;
};

/** `today` y las horas van en la zona de quien mira. */
export type FollowUpList = { items: FollowUp[]; total: number; today: string };

/** `at` es lo que la persona tenía a la vista: si ya cambió, no se pisa. */
export const followUpSchema = z.discriminatedUnion("result", [
  z.object({ result: z.enum(["hecha", "concluida", "no_realizada"]), at: z.string().datetime() }),
  z.object({
    result: z.literal("reagendada"),
    at: z.string().datetime(),
    day: z.string().refine((value) => parseDay(value) !== null, "Elige una fecha válida"),
    time: z.string().refine((value) => parseClock(value) !== null, "Elige una hora válida").nullable(),
  }),
]);
export type FollowUpInput = z.infer<typeof followUpSchema>;
export type FollowUpAnswer = FollowUpInput extends infer T ? T extends unknown ? Omit<T, "at"> : never : never;

/** Con esto se recuerda en la pestaña lo que se dejó para después; si se reagenda, vuelve a contar. */
export const followUpKey = (item: Pick<FollowUp, "kind" | "id" | "at">) => `${item.kind}:${item.id}:${item.at}`;
