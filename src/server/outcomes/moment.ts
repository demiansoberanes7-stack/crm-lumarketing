import { sql, type SQL } from "drizzle-orm";
import { schema } from "@/lib/db";

const t = schema.projectTask;

/** Fin de un día de calendario en la zona del negocio, como instante UTC. */
export const endOfDay = (column: SQL, timezone: string) => sql`(((${column}::date + 1)::timestamp at time zone ${timezone}) at time zone 'UTC')`;

/** La tarea vence a una hora: tiene horario y su fecha límite no es posterior a él. */
export const taskHasTime = (timezone: string): SQL<boolean> =>
  sql<boolean>`(${t.endAt} is not null and (${t.dueDate} is null or ${t.dueDate}::date <= ((${t.endAt} at time zone 'UTC') at time zone ${timezone})::date))`;

/** Cuándo vence: al terminar su horario o, si solo tiene día, al acabar ese día. */
export const taskMoment = (timezone: string): SQL =>
  sql`(case when ${taskHasTime(timezone)} then ${t.endAt} else ${endOfDay(sql`${t.dueDate}`, timezone)} end)`;
