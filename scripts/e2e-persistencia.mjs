/**
 * E2E de persistencia: lo que se guarda, se queda.
 *   1. Guardados simultáneos de secciones distintas de Configuración: quedan todos.
 *   2. El mismo mensaje entregado cinco veces a la vez: una fila y un "sin leer".
 *   3. Un mensaje recuperado días después se guarda sin respuesta automática.
 *   4. Un turno del agente cortado por un reinicio se rescata sin reiniciar.
 *
 * Requiere app local viva, WA_MOCK_ENABLED=true y DATABASE_URL de prueba.
 *   node --env-file=.env scripts/e2e-persistencia.mjs
 */
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
const RUN = Date.now().toString(36);
const PN = "PN-PERSISTENCIA-E2E";
let cookie = "";
let failures = 0;

function ok(name, condition, extra = "") {
  if (!condition) failures++;
  console.log(`  ${condition ? "OK  " : "FAIL"} ${name}${!condition && extra ? ` — ${extra}` : ""}`);
}

async function api(path, method = "GET", body) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", origin: BASE, ...(cookie ? { cookie } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const setCookie = res.headers.getSetCookie?.() ?? [];
  if (setCookie.length) cookie = setCookie.map((value) => value.split(";")[0]).join("; ");
  return { ok: res.ok, status: res.status, json: await res.json().catch(() => null) };
}

async function until(predicate, timeout) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await predicate()) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

const isLocal = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
if (!isLocal(BASE) || !isLocal(process.env.DATABASE_URL) || process.env.WA_MOCK_ENABLED !== "true") {
  console.error("Este guion solo corre contra una app y una base locales, con WA_MOCK_ENABLED=true.");
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { max: 2 });
try {
  const user = { email: "e2e@zorro.test", password: "password-e2e-123", name: "Operador E2E" };
  let auth = await api("/api/auth/sign-up/email", "POST", user);
  if (!auth.ok) auth = await api("/api/auth/sign-in/email", "POST", user);
  ok("sesión de prueba", auth.ok, `HTTP ${auth.status}`);

  // 1. Guardados simultáneos
  const lost = [];
  for (let round = 0; round < 5; round++) {
    const company = `Empresa ${RUN}-${round}`;
    const segment = `Segmento ${RUN}-${round}`;
    const accent = `#1${round}2b3c`;
    const commissionRateBps = 100 + round;
    const showPhone = round % 2 === 0;
    const saves = await Promise.all([
      api("/api/settings/business", "PUT", { companyName: company }),
      api("/api/settings/business", "PUT", { commissionRateBps }),
      api("/api/settings/ficha-design", "PUT", { showPhone }),
      api("/api/settings/branding", "PUT", { accent, currency: "MXN" }),
      api("/api/segments/saved", "PUT", { name: segment, entity: "contacts" }),
    ]);
    if (saves.some((save) => !save.ok)) lost.push(`HTTP ${saves.map((save) => save.status)}`);
    const [business, ficha, branding, segments] = await Promise.all([
      api("/api/settings/business"), api("/api/settings/ficha-design"),
      api("/api/settings/branding"), api("/api/segments"),
    ]);
    const text = JSON.stringify(business.json);
    if (!text.includes(company)) lost.push("empresa");
    if (!text.includes(`"commissionRateBps":${commissionRateBps}`)) lost.push("comisión");
    if (ficha.json?.design?.showPhone !== showPhone) lost.push("ficha");
    if (!JSON.stringify(branding.json).includes(accent)) lost.push("color");
    const created = segments.json?.segments?.find((item) => item.name === segment);
    if (!created) lost.push("segmento");
    else await api(`/api/segments/saved?id=${created.id}`, "DELETE");
  }
  ok("25 guardados simultáneos de Configuración: ninguno se pierde", lost.length === 0, lost.join(", "));

  // 2. Entregas repetidas
  await api("/api/settings/whatsapp", "PUT", { wabaId: "WABA-PERSISTENCIA", phoneNumberId: PN, token: "tok-persistencia" });
  const waMessageId = `wamid.persistencia.${RUN}`;
  const inbound = {
    phoneNumberId: PN, from: `521462${String(Date.now()).slice(-7)}`, name: `Persistencia ${RUN}`,
    text: "hola", waMessageId, timestamp: Math.floor(Date.now() / 1000),
  };
  const deliveries = await Promise.all(Array.from({ length: 5 }, () => api("/api/dev/wa-mock/inbound", "POST", inbound)));
  ok("las cinco entregas reciben acuse", deliveries.every((delivery) => delivery.ok));
  await until(async () => (await sql`select 1 from message where wa_message_id = ${waMessageId}`).length > 0, 15_000);
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  const rows = await sql`
    select m.id, m.organization_id, m.conversation_id, c.unread_count
    from message m join conversation c on c.id = m.conversation_id where m.wa_message_id = ${waMessageId}`;
  ok("un solo mensaje guardado", rows.length === 1, `filas=${rows.length}`);
  ok("un solo «sin leer»", rows[0]?.unread_count === 1, `sin leer=${rows[0]?.unread_count}`);

  // 3. Mensaje de hace diez días
  const oldId = `wamid.antiguo.${RUN}`;
  await api("/api/dev/wa-mock/inbound", "POST", { ...inbound, waMessageId: oldId, timestamp: inbound.timestamp - 10 * 86_400 });
  let old = [];
  await until(async () => (old = await sql`select id from message where wa_message_id = ${oldId}`).length > 0, 15_000);
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  ok("el mensaje antiguo llega a la bandeja", old.length === 1);
  ok("y no despierta al agente",
    (await sql`select 1 from agent_turn where source_message_id = ${old[0]?.id ?? ""}`).length === 0);

  // 4. Turno cortado por un reinicio
  const turnId = `at_e2e_${RUN}`;
  await sql`delete from agent_turn where conversation_id = ${rows[0].conversation_id}`;
  await sql`
    insert into agent_turn (id, organization_id, conversation_id, source_message_id, status, attempts, locked_until, run_at)
    values (${turnId}, ${rows[0].organization_id}, ${rows[0].conversation_id}, ${rows[0].id}, 'running', 1, now() - interval '1 minute', now() - interval '6 minutes')`;
  const rescued = await until(
    async () => (await sql`select 1 from agent_turn where id = ${turnId} and (status <> 'running' or attempts > 1)`).length > 0,
    75_000
  );
  ok("el turno interrumpido se rescata sin reiniciar el CRM", rescued);
} finally {
  await sql.end();
}
console.log(failures ? `\n${failures} fallo(s)` : "\nTodo en verde");
process.exit(failures ? 1 : 0);
