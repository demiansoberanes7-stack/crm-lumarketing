/**
 * E2E de las citas que agenda la IA: el cliente pide por WhatsApp un día y una
 * hora, la IA contesta por ESE horario, reserva con su sí, no encima citas,
 * mueve la que ya existe y administración recibe el aviso.
 *
 * App en localhost con WA_MOCK_ENABLED=true, AGENDA=on, NOTIFICATIONS=on,
 * ALLOW_SIGNUP=true, META_GRAPH_BASE_URL y OPENROUTER_BASE_URL a los simuladores
 * (/api/dev/wa-mock/graph y /api/dev/ai-mock).
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1", "::1"].includes(new URL(BASE).hostname)) throw new Error("e2e-citas-ia solo puede ejecutarse contra localhost");

let failures = 0;
const check = (name, ok, detail) => {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 600)}`}`);
  if (!ok) failures += 1;
};
const run = Date.now().toString(36);
const jar = new Map();
async function api(path, method = "GET", data) {
  const res = await fetch(BASE + path, {
    method,
    headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  for (const item of res.headers.getSetCookie()) {
    const pair = item.split(";")[0];
    jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
  }
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text.slice(0, 300)}`);
  try { return JSON.parse(text); } catch { return null; }
}
async function until(read, accept, timeout = 40_000) {
  const end = Date.now() + timeout;
  let value;
  do { value = await read(); if (accept(value)) return value; await new Promise((r) => setTimeout(r, 300)); } while (Date.now() < end);
  return value;
}

await api("/api/auth/sign-up/email", "POST", { email: `citas-${run}@e2e.test`, password: "password-e2e-123", name: "Dirección" });
await api("/api/auth/organization", "POST", { name: `Citas ${run}` }).catch(() => null);
const phoneNumberId = `PN-CITAS-${run}`;
await api("/api/settings/whatsapp", "PUT", { wabaId: `WABA-${run}`, phoneNumberId, token: "token-local-mock" });
await api("/api/agent/profile", "PUT", { enabled: true, activeInNewConversations: true, disabledChannels: [], maxResponseWaitSeconds: 0 });
const day = [{ start: "06:00", end: "23:00" }];
await api("/api/calendar/settings", "PUT", {
  weeklyHours: { mon: day, tue: day, wed: day, thu: day, fri: day, sat: day, sun: day },
  slotMinutes: 30, minNoticeHours: 2, maxDaysAhead: 365,
});

let count = 0;
/** Un cliente que escribe y espera la respuesta de la IA. */
function client(name) {
  const from = `521664${String(Date.now()).slice(-5)}${count++ % 10}${Math.floor(Math.random() * 10)}`;
  let id = null;
  const replies = async () => {
    id ??= (await api("/api/conversations")).conversations.find((c) => c.contact?.name === name)?.id ?? null;
    return id ? (await api(`/api/conversations/${id}/messages`)).messages.filter((m) => m.direction === "out") : [];
  };
  return async (text) => {
    const before = (await replies()).length;
    await api("/api/dev/wa-mock/inbound", "POST", { phoneNumberId, from, name, text, waMessageId: `wamid.citas.${run}.${count++}` });
    const after = await until(replies, (list) => list.length > before);
    const reply = after.length > before ? after.at(-1).text : "(sin respuesta)";
    console.log(`     ${name}: ${text}\n     IA: ${reply.replace(/\n+/g, " / ")}`);
    return reply;
  };
}
const bookings = async () => (await api("/api/bookings")).bookings;
const far = new Date(Date.now() + 45 * 86_400_000).toISOString().slice(0, 10);

const ana = client(`Ana ${run}`);
let reply = await ana("¿Me puedes agendar una cita para mañana a las 3 pm?");
check("pide mañana a las 3 pm y le contestan por mañana a las 15:00", /mañana .* a las 15:00/.test(reply) && !/\bhoy\b/.test(reply), reply);
check("aún no hay cita: falta su sí", (await bookings()).length === 0);
reply = await ana("sí");
check("con su sí queda agendada, con el día y la hora", /quedó agendada para mañana .* a las 15:00/.test(reply), reply);
const [first] = await bookings();
check("la cita está en el calendario", (await bookings()).length === 1, first);

const notices = await until(async () => (await api("/api/notifications?limit=100")).notifications, (list) => list.some((n) => n.eventType === "booking.created" || n.title.includes("Cita nueva")));
check("administración recibe el aviso de la cita nueva", notices.some((n) => n.title.includes("Cita nueva")), notices.map((n) => n.title));

const beto = client(`Beto ${run}`);
reply = await beto("quiero una cita mañana a las 3 pm");
check("ese horario ya no se ofrece a otro cliente", /ya está ocupado/.test(reply) && /14:30/.test(reply) && /15:30/.test(reply), reply);
check("y no se encimó ninguna cita", (await bookings()).length === 1);
reply = await beto(`una cita el ${far} a las 10:15`);
check("acepta una fecha a 45 días y una hora que no cae en la rejilla", /a las 10:15\. ¿Te agendo/.test(reply), reply);
reply = await beto("sí");
check("la fecha lejana queda agendada a esa hora", /quedó agendada para .* a las 10:15/.test(reply) && (await bookings()).length === 2, reply);

reply = await ana("cambia mi cita a mañana a las 5 pm");
check("cambiar la cita revisa la hora nueva", /a las 17:00/.test(reply), reply);
reply = await ana("sí");
const after = await bookings();
check("la cita se mueve en vez de duplicarse", /quedó cambiada para mañana .* a las 17:00/.test(reply) && after.length === 2, { reply, total: after.length });

const carla = client(`Carla ${run}`);
reply = await carla("una cita mañana a las 11:30 pm");
check("fuera de horario: lo dice y propone lo más cercano", /fuera del horario/.test(reply) && /22:30/.test(reply), reply);

console.log(failures ? `\n${failures} comprobaciones fallaron` : "\nCitas de la IA: OK");
process.exit(failures ? 1 : 0);
