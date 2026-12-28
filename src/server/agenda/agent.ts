import { and, asc, eq, gte } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import {
  addDaysISO,
  dayIsoInTz,
  dayLabelInTz,
  timeInTz,
  todayInTz,
  weekdayKeyOf,
  zonedWallClockToUtc,
} from "@/lib/time/slots";
import {
  computeAvailability,
  findSlot,
  slotRejectionMessage,
  type AvailableSlot,
} from "@/server/agenda/availability";
import { getSettings, type CalendarSettings } from "@/server/agenda/settings";
import { replaceOffers } from "@/server/agenda/offers";
import {
  BookingError,
  createSessionBooking,
  rescheduleForConversation,
} from "@/server/agenda/service";

/**
 * 015 — Lo que el agente incluido puede hacer con la agenda.
 *
 * Vive aquí y no en el pipeline para que el pipeline no aprenda de agendas: el
 * turno pide "ofrece" o "reserva" y recibe el texto que hay que mandar.
 *
 * Regla que atraviesa las dos operaciones: el modelo NO redacta horarios. Dice
 * qué día y qué hora pidió el cliente; el motor comprueba y escribe la
 * respuesta. Y nada se agenda sin haberlo ofrecido antes: si el cliente pide
 * una hora concreta, se le repite con el día completo y se espera su sí.
 */

/** Días o alternativas que caben en un mensaje de chat. */
const SHOWN = 3;
/** Hasta dónde se busca el siguiente hueco cuando lo pedido no se puede. */
const SEARCH_DAYS = [14, 60];

export type AgendaTurn = {
  /** Lo que hay que enviarle al cliente. */
  text: string;
  /** false ⇒ no se pudo lo que pidió; el texto dice por qué y qué sí hay. */
  ok: boolean;
};

type Day = { iso: string; label: string; slots: AvailableSlot[] };

export async function offerSlots(input: {
  organizationId: string;
  conversationId: string;
  /** Día pedido por el cliente (YYYY-MM-DD), en la zona del negocio. */
  date?: string;
  /** Hora pedida por el cliente (HH:mm), en la zona del negocio. */
  time?: string;
  intro?: string;
  now?: Date;
}): Promise<AgendaTurn> {
  const { organizationId, conversationId, date, time } = input;
  const now = input.now ?? new Date();
  const settings = await getSettings(organizationId);
  const tz = settings.timezone;
  const today = todayInTz(now, tz);
  const lastDay = addDaysISO(today, settings.maxDaysAhead);

  const slotsBetween = (fromISO: string, toISO: string) =>
    fromISO > lastDay
      ? Promise.resolve([])
      : computeAvailability(organizationId, {
          settings,
          now,
          fromISO,
          toISO: toISO < lastDay ? toISO : lastDay,
        });
  // Se REGISTRA todo lo que el mensaje da por libre, no solo los ejemplos: así
  // el cliente puede elegir cualquier hora del rango y reservarla a la primera.
  const answer = async (ok: boolean, text: string, offered: AvailableSlot[]) => {
    await replaceOffers(
      organizationId,
      conversationId,
      offered.map((s) => ({ startUtc: s.startUtc, label: s.label }))
    );
    const intro = ok ? safeIntro(input.intro) : null;
    return { ok, text: intro ? `${intro}\n\n${text}` : text };
  };
  /** Los próximos días con lugar, a partir de `fromISO`. */
  const nextDays = async (fromISO: string): Promise<Day[]> => {
    for (const span of SEARCH_DAYS) {
      const days = groupByDay(await slotsBetween(fromISO, addDaysISO(fromISO, span)), tz, now);
      if (days.length > 0) return days.slice(0, SHOWN);
    }
    return [];
  };
  const offerDays = async (ok: boolean, lead: string, fromISO: string) => {
    const days = await nextDays(fromISO);
    if (days.length === 0) {
      return answer(false, `${ok ? "Por ahora no me quedan horarios libres." : lead} Déjame confirmarlo con el equipo y te aviso.`, []);
    }
    const list = days.map((d) => `• ${d.label}: ${ranges(d.slots, settings)}`).join("\n");
    return answer(
      ok,
      `${lead}\n${list}\n\nDime qué día y hora te queda mejor. Si prefieres otra fecha, también la reviso.`,
      days.flatMap((d) => d.slots)
    );
  };

  if (date) {
    const daySlots = date < today ? [] : await slotsBetween(date, date);
    const noon = zonedWallClockToUtc(date, "12:00", tz)!.toISOString();
    const dayLabel = spokenDay(noon, tz, now);
    const from = date < today ? today : date > lastDay ? today : date;

    if (!time) {
      if (daySlots.length > 0) {
        return answer(true, `Para ${dayLabel} tengo lugar ${ranges(daySlots, settings)}. ¿A qué hora te queda bien?`, daySlots);
      }
      return offerDays(false, `${dayProblem(date, dayLabel, settings, today, lastDay)} Lo más próximo que tengo:`, from);
    }

    const wanted = zonedWallClockToUtc(date, time, tz)!.toISOString();
    const slot = date > lastDay ? null : await findSlot(organizationId, wanted, { settings, now });
    if (slot) {
      const offered = daySlots.some((s) => s.startUtc === slot.startUtc) ? daySlots : [...daySlots, slot];
      return answer(true, `Sí tengo lugar ${dayLabel} a las ${time}. ¿Te agendo en ese horario?`, offered);
    }
    const reason =
      slotRejectionMessage({ settings, whenISO: wanted, durationMinutes: settings.slotMinutes, now }) ??
      `Ese horario ya está ocupado (${dayLabel}, ${time}).`;
    if (daySlots.length > 0) {
      const distance = (s: AvailableSlot) => Math.abs(Date.parse(s.startUtc) - Date.parse(wanted));
      const near = [...daySlots]
        .sort((a, b) => distance(a) - distance(b))
        .slice(0, SHOWN)
        .sort((a, b) => Date.parse(a.startUtc) - Date.parse(b.startUtc));
      return answer(
        false,
        `${reason} Lo más cercano que tengo para ${dayLabel}:\n${near.map((s) => `• ${timeInTz(s.startUtc, tz)}`).join("\n")}\n\n¿Te sirve alguno o prefieres otro día u hora?`,
        daySlots
      );
    }
    return offerDays(false, `${isClosed(date, settings) ? dayProblem(date, dayLabel, settings, today, lastDay) : reason} Lo más próximo que tengo:`, from);
  }

  if (time) {
    // «¿Tienes algo a las 5?»: los próximos días en que esa hora está libre.
    const found: AvailableSlot[] = [];
    for (let i = 0; i < SEARCH_DAYS[0]! && found.length < SHOWN; i++) {
      const day = addDaysISO(today, i);
      if (day > lastDay) break;
      if (isClosed(day, settings)) continue;
      const slot = await findSlot(organizationId, zonedWallClockToUtc(day, time, tz)!.toISOString(), { settings, now });
      if (slot) found.push(slot);
    }
    if (found.length > 0) {
      const list = found.map((s) => `• ${spokenDay(s.startUtc, tz, now)} a las ${time}`).join("\n");
      return answer(true, `A esa hora tengo:\n${list}\n\n¿Qué día te queda mejor?`, found);
    }
    return offerDays(false, `A las ${time} no tengo lugar en los próximos días. Lo que sí tengo:`, today);
  }

  return offerDays(true, "Estos son los días más próximos con lugar:", today);
}

export async function bookSlot(input: {
  organizationId: string;
  conversationId: string;
  date: string;
  time: string;
  /** Mover la cita vigente del cliente en vez de crear otra. */
  reschedule?: boolean;
  title?: string | null;
  confirmation?: string;
  now?: Date;
}): Promise<AgendaTurn> {
  const { organizationId, conversationId, date, time } = input;
  const now = input.now ?? new Date();
  const { timezone } = await getSettings(organizationId);
  const startUtc = zonedWallClockToUtc(date, time, timezone)!.toISOString();
  // El día y la hora los escribe el motor, con lo que de verdad quedó guardado.
  const when = `${spokenDay(startUtc, timezone, now)} a las ${time}`;

  const own = await upcomingBookings(organizationId, conversationId, now);
  if (own.some((b) => b.at.toISOString() === startUtc)) {
    return { ok: true, text: `Tu cita ya está registrada para ${when}. ¡Te esperamos!` };
  }

  try {
    const moving = input.reschedule === true && own.length > 0;
    const result = moving
      ? await rescheduleForConversation({ organizationId, conversationId, startUtc, now: input.now })
      : await createSessionBooking({
          organizationId,
          conversationId,
          startUtc,
          source: "ai",
          title: input.title,
          requireOffer: true,
          now: input.now,
        });

    const base = `${safeIntro(input.confirmation) ?? "¡Listo!"}\n\n${moving ? "Tu cita quedó cambiada para" : "Tu cita quedó agendada para"} ${when}.`;
    if (result.meetingLink) {
      return { ok: true, text: `${base}\nEnlace: ${result.meetingLink}` };
    }
    if (result.linkPending) {
      // La cita existe; el enlace no. No se promete lo que no se tiene.
      return { ok: true, text: `${base}\nEn un momento te comparto el enlace por aquí.` };
    }
    return { ok: true, text: base };
  } catch (err) {
    if (!(err instanceof BookingError)) throw err;
    // Se ocupó, o aún no se le había ofrecido: se revisa ESE horario y se
    // contesta con lo que hay, en vez de repetir una lista fija.
    if (err.code === "slot_taken" || err.code === "slot_not_offered") {
      const turn = await offerSlots({ organizationId, conversationId, date, time, now: input.now });
      return { ok: false, text: turn.text };
    }
    return { ok: false, text: BOOKING_FAILED };
  }
}

/** Lo único honesto si el motor falla: nunca la confirmación que redactó el modelo. */
export const BOOKING_FAILED =
  "No pude agendarlo en este momento. Lo reviso con el equipo y te confirmo.";

/** Citas vigentes del cliente de esta conversación, de la más próxima en adelante. */
async function upcomingBookings(organizationId: string, conversationId: string, now: Date) {
  const { booking, conversation } = schema;
  return getDb()
    .select({ at: booking.scheduledAt, title: booking.title })
    .from(booking)
    .innerJoin(conversation, eq(conversation.contactId, booking.contactId))
    .where(
      scoped(
        booking.organizationId,
        organizationId,
        and(
          eq(conversation.id, conversationId),
          eq(booking.kind, "session"),
          eq(booking.status, "agendada"),
          gte(booking.scheduledAt, now)
        )
      )
    )
    .orderBy(asc(booking.scheduledAt))
    .limit(SHOWN);
}

/**
 * Lo que el modelo necesita para convertir «mañana» o «el jueves» en una fecha,
 * y para saber si el cliente ya tiene cita.
 */
export async function agendaContext(
  organizationId: string,
  conversationId: string,
  timezone: string,
  now = new Date()
): Promise<string> {
  const today = todayInTz(now, timezone);
  const calendar = Array.from({ length: 14 }, (_, i) => {
    const iso = addDaysISO(today, i);
    return `${dayLabelInTz(zonedWallClockToUtc(iso, "12:00", timezone)!.toISOString(), timezone, now)} = ${iso}`;
  });
  const own = await upcomingBookings(organizationId, conversationId, now);
  return [
    `CALENDARIO: ${calendar.join("; ")}. Para fechas posteriores, sigue la cuenta.`,
    own.length > 0
      ? `CITAS VIGENTES DE ESTE CLIENTE: ${own.map((b) => `${dayIsoInTz(b.at, timezone)} ${timeInTz(b.at.toISOString(), timezone)}${b.title ? ` (${b.title})` : ""}`).join("; ")}.`
      : "Este cliente no tiene ninguna cita vigente.",
  ].join("\n");
}

/** «mañana sábado 26 de diciembre», «el jueves 14 de enero». */
function spokenDay(startUtc: string, timezone: string, now: Date): string {
  const label = dayLabelInTz(startUtc, timezone, now).replace(",", "");
  return /^(hoy|mañana) /.test(label) ? label : `el ${label}`;
}

function groupByDay(slots: AvailableSlot[], timezone: string, now: Date): Day[] {
  const days = new Map<string, Day>();
  for (const slot of slots) {
    const iso = dayIsoInTz(new Date(slot.startUtc), timezone);
    const day = days.get(iso);
    if (day) day.slots.push(slot);
    else days.set(iso, { iso, label: spokenDay(slot.startUtc, timezone, now), slots: [slot] });
  }
  return [...days.values()];
}

/** «entre las 08:00 y las 12:30, a las 15:00»: horas en que puede EMPEZAR la cita. */
export function ranges(
  slots: AvailableSlot[],
  settings: Pick<CalendarSettings, "timezone" | "slotMinutes" | "bufferMinutes">
): string {
  const step = (settings.slotMinutes + Math.max(0, settings.bufferMinutes)) * 60_000;
  const runs: { first: string; last: string }[] = [];
  for (const { startUtc } of slots) {
    const run = runs.at(-1);
    if (run && Date.parse(startUtc) - Date.parse(run.last) === step) run.last = startUtc;
    else runs.push({ first: startUtc, last: startUtc });
  }
  const clock = (iso: string) => timeInTz(iso, settings.timezone);
  return runs
    .map((r) => (r.first === r.last ? `a las ${clock(r.first)}` : `entre las ${clock(r.first)} y las ${clock(r.last)}`))
    .join(", ");
}

function isClosed(day: string, settings: CalendarSettings): boolean {
  const weekday = weekdayKeyOf(day, settings.timezone);
  return !weekday || (settings.weeklyHours[weekday] ?? []).length === 0;
}

function dayProblem(day: string, label: string, settings: CalendarSettings, today: string, lastDay: string): string {
  if (day < today) return "Esa fecha ya pasó.";
  if (day > lastDay) return `Por ahora solo agendamos hasta ${settings.maxDaysAhead} días en adelante.`;
  if (isClosed(day, settings)) return `No atendemos ${label}.`;
  return `Ya no me quedan horarios libres para ${label}.`;
}

/**
 * La frase de entrada del modelo se descarta si menciona días u horas: esos los
 * dice el motor. Así no vuelve a salir «elige para mañana» sobre una lista de hoy.
 */
export function safeIntro(text: string | undefined): string | null {
  const intro = text?.trim();
  if (!intro) return null;
  return /\d|\b(hoy|mañana|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|tomorrow|today)\b/i.test(intro) ? null : intro;
}
