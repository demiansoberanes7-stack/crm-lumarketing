import type { NotificationSchedule } from "./catalog";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

function localParts(date: Date, timeZone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { day: WEEKDAYS.indexOf(get("weekday")), minutes: Number(get("hour")) * 60 + Number(get("minute")) };
}

export function isWithin(schedule: NotificationSchedule | null, date: Date, timeZone: string): boolean {
  if (!schedule) return true;
  const { day, minutes } = localParts(date, timeZone);
  return schedule.days.includes(day) && minutes >= toMinutes(schedule.from) && minutes < toMinutes(schedule.to);
}

/**
 * La misma fecha si cae dentro del horario; si no, el siguiente inicio. En el
 * cambio de horario de verano puede quedar una hora corrido, nunca perderse.
 */
export function nextAllowed(schedule: NotificationSchedule | null, date: Date, timeZone: string): Date {
  if (!schedule || isWithin(schedule, date, timeZone)) return date;
  const { day, minutes } = localParts(date, timeZone);
  const from = toMinutes(schedule.from);
  for (let ahead = 0; ahead <= 7; ahead++) {
    if (!schedule.days.includes((day + ahead) % 7)) continue;
    const wait = ahead * 1440 + from - minutes;
    if (wait > 0) return new Date(date.getTime() + wait * 60_000);
  }
  return date;
}
