/**
 * Avisos que salen de la revisión de cada minuto: insumos, sucursales, ofertas,
 * cobros, deudas, rentas, proyectos, cumpleaños, correo, accesos y respaldos.
 * Requiere una base de pruebas VACÍA (la primera empresa es la principal).
 */
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
const db = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => undefined });
let failures = 0;
const check = (name, ok, detail) => { if (!ok) failures++; console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 600)}`}`); };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const run = Date.now().toString(36);
const PASSWORD = "clave-de-prueba-1";

function session() {
  const jar = new Map();
  return async (path, method = "GET", body) => {
    const res = await fetch(BASE + path, { method, headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const item of res.headers.getSetCookie()) { const [pair] = item.split(";"); jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)); }
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${JSON.stringify(data)}`);
    return data;
  };
}
async function company(name) {
  const call = session();
  await call("/api/auth/sign-up/email", "POST", { email: `${name}-${run}@e2e.test`, password: PASSWORD, name });
  await call("/api/auth/organization", "POST", { name: `${name} ${run}` });
  const [row] = await db`select m.organization_id as org, u.id from "user" u join member m on m.user_id = u.id where u.email = ${`${name}-${run}@e2e.test`}`;
  return { call, ...row };
}

try {
  const owner = await company("alfa");
  const other = await company("beta");
  await owner.call("/api/settings/team", "POST", { name: "Asesor", email: `asesor-${run}@e2e.test`, password: PASSWORD, role: "member" });
  const advisor = session();
  await advisor("/api/auth/sign-in/email", "POST", { email: `asesor-${run}@e2e.test`, password: PASSWORD });

  const { rules } = await owner.call("/api/settings/notifications/rules");
  const NEW = ["supply.low", "supply.out", "production.created", "branch.product_out", "offer.created", "contact.customer", "contact.birthday", "email.received", "comment.created", "review.created", "contract.created", "charge.due_soon", "debt.due_soon", "rent.ending", "task.completed", "project.due_soon", "survey.answered", "project.client_note", "team.login", "backup.failed"];
  check("cada aviso nuevo trae su regla", NEW.every((type) => rules.some((rule) => rule.eventType === type)), NEW.filter((type) => !rules.some((rule) => rule.eventType === type)));
  for (const rule of rules.filter((item) => !item.active)) await owner.call(`/api/settings/notifications/rules/${rule.id}`, "PATCH", { active: true });
  // Las reglas no avisan de lo anterior a ellas: se fechan antes para no esperar.
  await db`update alert_rule set created_at = now() at time zone 'utc' - interval '2 hours'`;
  // El aviso sale 8 horas antes del día: con 24 la prueba da igual a cualquier hora.
  await db`update alert_rule set threshold_minutes = 1440 where event_type = 'contact.birthday'`;

  // ── Lo que pasó hace unos minutos ──
  const ago = db`(now() at time zone 'utc' - interval '5 minutes')`;
  const org = owner.org;
  const { contact: ana } = await owner.call("/api/contacts", "POST", { name: "Ana Prueba", phone: `52664${String(Date.now()).slice(-7)}`, isCustomer: true });
  await owner.call("/api/modulo-insumos", "POST", { name: "Cera", unit: "kg", unitPriceCents: null, minimumQuantity: 5, openingQuantity: 2 });
  await owner.call("/api/modulo-insumos", "POST", { name: "Pabilo", unit: "m", unitPriceCents: null, minimumQuantity: 5, openingQuantity: 5 });
  await owner.call("/api/modulo-insumos", "POST", { name: "Frasco", unit: "pza", unitPriceCents: null, minimumQuantity: 5, openingQuantity: 90 });
  await owner.call("/api/modulo-insumos", "POST", { name: "Aroma", unit: "l", unitPriceCents: null, minimumQuantity: 1, openingQuantity: 0 });
  await owner.call("/api/modulo-insumos", "POST", { name: "Sin contar", unit: "l", unitPriceCents: null, minimumQuantity: 1, openingQuantity: null });
  await other.call("/api/modulo-insumos", "POST", { name: "Ajeno", unit: "kg", unitPriceCents: null, minimumQuantity: 5, openingQuantity: 1 });
  await db`update modulo_insumos_material set updated_at = ${ago}`;
  await db`update modulo_insumos_movement set created_at = ${ago}`;
  const { product } = await owner.call("/api/catalog", "POST", { name: "Vela", tipo: "producto", price: 5000 });
  const { branch } = await owner.call("/api/branches", "POST", { name: "Centro" });
  await owner.call(`/api/branches/${branch.id}/inventory`, "PUT", { productId: product.id, quantity: 0 });
  await db`update branch_inventory set created_at = now() at time zone 'utc' - interval '1 day', updated_at = ${ago}`;
  const { instructivo } = await owner.call("/api/modulo-insumos/instructivos", "POST", { productId: product.id });
  const [version] = await db`select id from modulo_insumos_instruction_version where instruction_id = ${instructivo.id} limit 1`;
  await db`insert into modulo_insumos_production (id, organization_id, instruction_id, instruction_version_id, pieces, cost_cents, waste_cost_cents, idempotency_key, created_at) values (${`mp_${run}`}, ${org}, ${instructivo.id}, ${version.id}, 12, 0, 0, ${run}, ${ago})`;
  await db`insert into property_offer (id, organization_id, code, contact_id, property_id, status, asking_price_cents, current_amount_cents, created_at) values (${`of_${run}`}, ${org}, 'OF-1', ${ana.id}, ${product.id}, 'enviada', 100, 100, ${ago})`;
  await db`update contact set customer_since = ${ago}, birth_date = to_char((now() at time zone 'America/Tijuana')::date + 1, '"1990"-MM-DD') where id = ${ana.id}`;
  await db`insert into email_account (id, organization_id, label, email_address, enabled, smtp_host, smtp_user, smtp_pass_cipher, smtp_pass_iv, smtp_pass_tag, imap_host, imap_user, imap_pass_cipher, imap_pass_iv, imap_pass_tag) values (${`ea_${run}`}, ${org}, 'Ventas', 'ventas@ejemplo.test', false, 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x', 'x')`;
  await db`insert into email_message (id, organization_id, account_id, message_id, from_email, "to", subject, direction, seen, created_at) values (${`em_${run}`}, ${org}, ${`ea_${run}`}, ${run}, 'cliente@ejemplo.test', '[]'::jsonb, 'ASUNTO SECRETO', 'inbound', false, ${ago})`;
  await db`insert into social_comment (id, organization_id, platform, external_comment_id, post_external_id, author_external_id, body, comment_time, created_at) values (${`sc_${run}`}, ${org}, 'instagram', ${run}, 'p', 'a', 'COMENTARIO SECRETO', ${ago}, ${ago})`;
  await owner.call("/api/contratos", "POST", { title: "Contrato de Ana", template: "corretaje", campos: { COMPRADOR: "Ana" }, contactId: ana.id });
  await db`update contract_document set created_at = ${ago}`;
  const { taskId } = await owner.call("/api/tareas", "POST", { title: "Pintar", estado: "terminado" });
  await db`update project_task set updated_at = ${ago}, archived_at = now() where id = ${taskId}`;
  const { projectId } = await owner.call("/api/projects", "POST", { name: "Remodelación", contactId: ana.id });
  await db`update project set status = 'en_proceso', estado = 'activo', end_date = now() + interval '1 day' where id = ${projectId}`;
  await db`insert into project_survey (project_id, organization_id, quality, timing, attention, communication, overall, answered_at) values (${projectId}, ${org}, 5, 5, 5, 5, 5, ${ago})`;
  await db`insert into project_client_note (id, organization_id, project_id, name, body, created_at) values (${`pnote_${run}`}, ${org}, ${projectId}, ${"Clara"}, ${"Una duda"}, ${ago})`;
  await db`insert into charge (id, organization_id, contact_id, concept, total_amount, paid_amount, due_date, status) values (${`ch_${run}`}, ${org}, ${ana.id}, 'Renta', 100000, 0, now() + interval '1 day', 'pendiente')`;
  await db`insert into company_debt (id, organization_id, concept, creditor, original_amount, remaining_amount, payment_amount, start_date, next_payment_date) values (${`cd_${run}`}, ${org}, 'Camioneta', 'Banco', 100000, 90000, 10000, now()::date, now()::date + 1)`;
  await db`insert into rental_contract (id, organization_id, contact_id, tenant_name, monthly_rent, start_date, end_date) values (${`rc_${run}`}, ${org}, ${ana.id}, 'Ana Prueba', 100000, now()::date, now()::date + 10)`;
  await db`insert into google_business_location (id, organization_id, name) values (${`gl_${run}`}, ${org}, 'Local')`;
  await db`insert into google_business_review (id, organization_id, location_id, review_name, rating, create_time) values (${`gr_${run}`}, ${org}, ${`gl_${run}`}, ${run}, 2, ${ago})`;
  await db`insert into saas_backup_run (id, kind, status, created_at, finished_at) values (${`br_${run}`}, 'full', 'failed', ${ago}, ${ago})`;
  await db`update session set created_at = ${ago} where user_id <> ${owner.id}`;

  const EXPECTED = {
    "supply.low": "Se está terminando: Cera", "supply.out": "Se terminó: Aroma", "production.created": "Elaboración registrada: 12 de Vela", "branch.product_out": "Agotado en sucursal: Vela",
    "offer.created": "Oferta nueva: Vela", "contact.customer": "Cliente nuevo: Ana Prueba", "contact.birthday": "Cumpleaños de: Ana Prueba", "email.received": "Correo nuevo: Ventas",
    "comment.created": "Comentario nuevo: Instagram", "review.created": "Reseña nueva: 2 de 5 estrellas", "contract.created": "Contrato guardado: Contrato de Ana", "charge.due_soon": "Cobro por vencer: Ana Prueba",
    "debt.due_soon": "Pago próximo: Camioneta", "rent.ending": "Renta por terminar: Ana Prueba", "task.completed": "Tarea terminada: Pintar", "project.due_soon": "Entrega próxima: Remodelación",
    "survey.answered": "Encuesta contestada: Remodelación", "project.client_note": "Nota del cliente: Remodelación", "team.login": "Entró al CRM: Asesor", "backup.failed": "Falló un respaldo",
  };
  const inbox = async (call) => (await call("/api/notifications?limit=100")).notifications;
  const until = Date.now() + 170_000;
  let mine = [];
  while (Date.now() < until) {
    mine = await inbox(owner.call);
    if (Object.values(EXPECTED).every((title) => mine.some((item) => item.title === title))) break;
    await wait(3000);
  }
  for (const [type, title] of Object.entries(EXPECTED)) check(`${type}: «${title}»`, mine.some((item) => item.title === title), mine.map((item) => item.title));
  const low = mine.filter((item) => item.title.startsWith("Se está terminando"));
  check("avisa del que está en su mínimo exacto y no de los que alcanzan ni de los sin contar", low.map((item) => item.title).sort().join() === "Se está terminando: Cera,Se está terminando: Pabilo", low.map((item) => item.title));
  check("dice cuánto queda", low.some((item) => item.body === "Quedan 2 kg y el mínimo es 5."), low);
  check("nunca copia asuntos ni comentarios", !JSON.stringify(mine).includes("SECRETO") && !JSON.stringify(await db`select data from app_event`).includes("SECRETO"));

  const theirs = await inbox(other.call);
  check("la otra empresa solo ve lo suyo", theirs.every((item) => !/Cera|Aroma|Vela|Ana Prueba|Camioneta|respaldo/.test(item.title)) && theirs.some((item) => item.title === "Se está terminando: Ajeno"), theirs.map((item) => item.title));
  const advised = await inbox(advisor);
  check("un asesor no recibe insumos, dinero, contratos ni respaldos", advised.length === 0, advised.map((item) => item.title));

  await wait(70_000);
  const again = await inbox(owner.call);
  check("la siguiente revisión no repite ninguno", Object.values(EXPECTED).every((title) => again.filter((item) => item.title === title).length === 1), again.map((item) => item.title));
  const [{ n }] = await db`select count(*)::int as n from app_event where status = 'failed' or attempts > 0`;
  check("ningún evento falló", n === 0, n);
} catch (error) {
  failures++;
  console.log(`FAIL ${error.stack}`);
} finally {
  await db.end();
}
console.log(failures ? `${failures} fallas` : "Todo bien");
process.exit(failures ? 1 : 0);
