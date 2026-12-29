/**
 * E2E del ciclo del cliente: que las cifras cuenten solo lo que existe.
 *
 * Ofertas sin cliente ni propiedad fuera de los totales, costos según su
 * vigencia, un total por moneda, y ningún registro que apunte a otro negocio. La app debe correr en localhost con ALLOW_SIGNUP=true, y este guion
 * con el mismo DATABASE_URL.
 */
import postgres from "postgres";

const BASE = process.env.APP_BASE_URL ?? "http://localhost:3000";
for (const url of [BASE, process.env.DATABASE_URL]) {
  if (!["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname)) {
    throw new Error("e2e-ciclo-cliente solo puede ejecutarse contra localhost");
  }
}

let failures = 0;
function check(name, ok, detail) {
  console.log(`${ok ? "OK  " : "FAIL"} ${name}${ok ? "" : ` → ${JSON.stringify(detail)?.slice(0, 400)}`}`);
  if (!ok) failures += 1;
}

const PASSWORD = "password-e2e-123";
const run = Date.now().toString(36);
const emailOf = (name) => `${name}-${run}@e2e.test`;

function browserSession() {
  const jar = new Map();
  const call = async (path, method = "GET", data) => {
    const res = await fetch(BASE + path, {
      method,
      headers: { origin: BASE, "content-type": "application/json", cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; ") },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
    for (const item of res.headers.getSetCookie()) {
      const [pair] = item.split(";");
      jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1));
    }
    return { status: res.status, json: await res.json().catch(() => null) };
  };
  call.cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  return call;
}
const must = (label, res) => {
  if (res.status >= 400) throw new Error(`${label}: ${res.status} ${JSON.stringify(res.json)}`);
  return res.json;
};

const db = postgres(process.env.DATABASE_URL, { onnotice: () => {}, max: 2 });
const owner = browserSession();
must("alta", await owner("/api/auth/sign-up/email", "POST", { email: emailOf("duena"), password: PASSWORD, name: "Dueña" }));
must("negocio", await owner("/api/auth/organization", "POST", { name: `Ciclo ${run}` }));
const [{ organization_id: org, user_id: ownerId }] = await db`select m.organization_id, m.user_id from member m join "user" u on u.id = m.user_id where u.email = ${emailOf("duena")}`;
const id = (kind) => `${kind}-${run}`;
const DAY = 86_400_000;
const at = (days) => new Date(Date.now() + days * DAY).toISOString();

// ── Cifras: solo cuenta lo que existe ──
await db`insert into contact ${db({ id: id("ct"), organization_id: org, wa_identity: `52664${run}1`, name: "Cliente real" })}`;
await db`insert into catalog_product ${db({ id: id("casa"), organization_id: org, name: "Casa real", price: 200_000_000, tipo: "inmueble" })}`;
await db`insert into property_offer ${db({ id: id("of"), organization_id: org, code: "OFR-REAL", contact_id: id("ct"), property_id: id("casa"), asking_price_cents: 200_000_000, current_amount_cents: 190_000_000 })}`;
// Así quedaron en producción: la oferta sobrevivió a su cliente y a su propiedad.
await db.begin(async (tx) => {
  await tx`set local session_replication_role = replica`;
  await tx`insert into property_offer ${tx({ id: id("fantasma"), organization_id: org, code: "OFR-SIN", contact_id: "ya-no-existe", property_id: "ya-no-existe", asking_price_cents: 127_000_000, current_amount_cents: 127_000_000 })}`;
});
for (const [key, cents, from, to] of [["vencido", 11_100, -700, -400], ["vigente", 99_900, -30, 300], ["futuro", 55_500, 200, 300]]) {
  await db`insert into service_cost ${db({ id: id(key), organization_id: org, catalog_product_id: id("casa"), service: "Venta", name: key, cost_cents: cents, effective_from: at(from), effective_to: at(to) })}`;
}

const listed = must("ofertas", await owner("/api/ofertas")).offers;
const board = must("dashboard", await owner("/api/dashboard?period=30d"));
const offers = board.offers ?? board.data?.offers;
check("la lista de Ofertas enseña solo la real", listed.length === 1 && listed[0].code === "OFR-REAL", listed.map((o) => o.code));
check("el Dashboard cuenta las mismas ofertas que la lista", offers?.total === 1 && offers?.negotiating === 1, offers);
check("el monto en negociación es el de la oferta real", offers?.currentValue === 190_000_000, offers);
const costs = must("costos", await owner(`/api/catalog/${id("casa")}/costs`));
check("el costo vigente no es el vencido ni el futuro", costs.flatCostCents === 99_900, costs.flatCostCents);
const commercial = must("comercial", await owner("/api/commercial?period=30d"));
check("Comercial suma solo costos vigentes en el periodo", JSON.stringify(commercial).includes("99900") && !JSON.stringify(commercial).includes("166500"), commercial);

// ── Dinero: un total por moneda, sin convertir ──
const day = new Date().toISOString();
const post = async (label, path, data, method = "POST") => must(label, await owner(path, method, data));
const debt = await post("deuda en dólares", "/api/debts", { concept: "Equipo", creditor: "Proveedor", originalAmount: 100_000, paymentAmount: 100_000, currency: "USD", startDate: day.slice(0, 10) });
const debtId = debt.id ?? debt.debt?.id;
await post("pagar deuda", `/api/debts/${debtId}/payments`, { amount: 100_000, method: "Transferencia", requestId: crypto.randomUUID() });
await post("gasto en pesos", "/api/expenses", { descripcion: "Luz", categoria: "Servicios", monto: 50_000, metodo: "Efectivo" });
await post("ingreso en pesos", "/api/charges", { monto: 300_000, metodo: "Efectivo", contactId: id("ct"), requestId: crypto.randomUUID() });
await post("cobro en dólares", "/api/finances/receivables", { concept: "Comisión", contactId: id("ct"), totalAmount: 500_000, currency: "USD" });
let balance = await post("balance", "/api/finances/balance", undefined, "GET");
const usdCharge = balance.cuentasPorCobrar.find((row) => row.currency === "USD");
const wrong = await owner("/api/charges", "POST", { chargeId: usdCharge.id, monto: 100_000, currency: "MXN", metodo: "Efectivo" });
check("un cobro en dólares no acepta pesos", wrong.status === 422 && /USD/.test(wrong.json.error.message), wrong);
await post("abono en dólares", "/api/charges", { chargeId: usdCharge.id, monto: 200_000, metodo: "Efectivo" });
balance = await post("balance", "/api/finances/balance", undefined, "GET");
const of = (currency) => balance.balance.porMoneda.find((row) => row.currency === currency);
check("los pesos no incluyen los dólares", of("MXN").ingresos === 300_000 && of("MXN").egresos === 50_000 && balance.balance.balance === 250_000, balance.balance);
check("los dólares tienen su propio total", of("USD").ingresos === 200_000 && of("USD").egresos === 100_000 && of("USD").balance === 100_000, balance.balance.porMoneda);
const [partial] = await db`select contact_id, currency from payment where charge_id = ${usdCharge.id}`;
check("el abono dice de qué cliente es y en qué moneda", partial.contact_id === id("ct") && partial.currency === "USD", partial);
const pdf = await fetch(`${BASE}/api/finances/balance?format=pdf`, { headers: { cookie: owner.cookie() } });
check("el PDF del balance sale con dos monedas", pdf.status === 200 && (await pdf.arrayBuffer()).byteLength > 1_000, pdf.status);

// ── Cotización: la moneda del producto manda ──
await db`insert into catalog_product ${db({ id: id("depa"), organization_id: org, name: "Depa en dólares", price: 15_000_000, currency: "USD", tipo: "inmueble" })}`;
const item = (productId, unitPrice) => ({ productId: id(productId), name: productId, quantity: 1, unitPrice });
const mixed = await owner("/api/quotes", "POST", { contactId: id("ct"), items: [item("casa", 100), item("depa", 100)] });
check("una cotización no mezcla pesos y dólares", mixed.status >= 400 && /moneda/.test(JSON.stringify(mixed.json)), mixed);
const quote = await post("cotización en dólares", "/api/quotes", { contactId: id("ct"), items: [item("depa", 15_000_000)], taxRate: 0 });
const quoteId = quote.id ?? quote.quoteId ?? quote.quote?.id;
await db`update quote set status = 'sent' where id = ${quoteId}`;
await post("aceptar", `/api/quotes/${quoteId}/status`, { status: "accepted" });
const [born] = await db`select currency, contact_id from charge where quote_id = ${quoteId}`;
check("el cobro nace en la moneda de la cotización", born?.currency === "USD" && born.contact_id === id("ct"), born);

// ── Crédito: cancelar conserva lo cobrado ──
const credit = await post("crédito", "/api/rentas/contratos", { contactId: id("ct"), tenantName: "Cliente real", monthlyRent: 100_000, startDate: "2026-01-05", endDate: "2026-03-05", paymentDay: 5 });
const [first] = await db`select id from charge where rental_contract_id = ${credit.id} order by due_date limit 1`;
await post("cobro del crédito", "/api/charges", { chargeId: first.id, monto: 100_000, metodo: "Efectivo" });
const blocked = await owner(`/api/rentas/contratos/${credit.id}`, "DELETE");
check("un crédito con cobros no se borra", blocked.status === 409 && blocked.json.error.code === "has_income", blocked);
await post("cancelar crédito", `/api/rentas/contratos/${credit.id}`, { status: "cancelado" }, "PATCH");
const [kept] = await db`select (select count(*)::int from payment where charge_id = ${first.id}) as pagos, (select count(*)::int from charge where rental_contract_id = ${credit.id} and status = 'cancelado') as cancelados`;
check("al cancelarlo se conserva el ingreso y lo demás deja de cobrarse", kept.pagos === 1 && kept.cancelados === 2, kept);

// ── Dos negocios: la base misma impide el cruce ──
const other = browserSession();
must("otra alta", await other("/api/auth/sign-up/email", "POST", { email: emailOf("otra"), password: PASSWORD, name: "Otra" }));
must("otro negocio", await other("/api/auth/organization", "POST", { name: `Ajeno ${run}` }));
const [{ organization_id: foreign }] = await db`select m.organization_id from member m join "user" u on u.id = m.user_id where u.email = ${emailOf("otra")}`;
const crossing = await db`insert into payment ${db({ id: id("cruce"), organization_id: foreign, contact_id: id("ct"), monto: 1, metodo: "x" })}`.then(() => null, (error) => error);
check("la base rechaza un pago con un cliente de otro negocio", crossing?.code === "23503", crossing?.message);
const [stage] = await db`select id from pipeline_stage where organization_id = ${org} limit 1`;
await db`insert into lead ${db({ id: id("l1"), organization_id: org, contact_id: id("ct"), stage_id: stage.id })}`;
const twice = await db`insert into lead ${db({ id: id("l2"), organization_id: org, contact_id: id("ct"), stage_id: stage.id })}`.then(() => null, (error) => error);
check("un contacto no puede tener dos oportunidades principales activas", twice?.code === "23505", twice?.message);
const crossed = await db`select count(*)::int as n from payment p join contact c on c.id = p.contact_id where c.organization_id <> p.organization_id`;
check("cero cruces entre negocios", crossed[0].n === 0, crossed);

// ── Cierres: uno por operación, con su propiedad, su cobro y su oportunidad ──
const wonOf = async () => ({
  tablero: (await post("dashboard", "/api/dashboard?period=30d", undefined, "GET")).byAdvisor.reduce((sum, row) => sum + row.won, 0),
  reporte: (await post("reporte", "/api/reports?periodo=actual", undefined, "GET")).report.figures.find((figure) => figure.key === "won").value,
});
await db`insert into contact ${db({ id: id("cc"), organization_id: org, wa_identity: `52664${run}5`, name: "Compradora", assigned_user_id: ownerId })}`;
await db`insert into lead ${db({ id: id("lc"), organization_id: org, contact_id: id("cc"), stage_id: stage.id })}`;
await db`insert into catalog_product ${db({ id: id("lote"), organization_id: org, name: "Lote real", price: 90_000_000, tipo: "inmueble" })}`;
const before = await wonOf();
const closings = `/api/contacts/${id("cc")}/cierres`;
const offer = await post("oferta", "/api/ofertas", { contactId: id("cc"), propertyId: id("casa") });
const offerId = offer.id ?? offer.offer?.id;
const early = await owner(closings, "POST", { offerId });
check("una oferta sin aceptar no se cierra", early.status === 422 && early.json.error.code === "offer_not_accepted", early);
await post("aceptar oferta", `/api/ofertas/${offerId}/events`, { kind: "aceptada" });
check("aceptar la oferta no registra el cierre solo", (await post("cierres", closings, undefined, "GET")).closings.length === 0);
const firstDeal = await post("cierre de la oferta", closings, { offerId, earningCents: 6_000_000, propertyStatus: "vendido" });
const [deal] = await db`select k.*, p.estado, (select count(*)::int from charge h where h.closing_id = k.id and h.total_amount = 6000000 and h.contact_id = k.contact_id) as cobros from closing k join catalog_product p on p.id = k.product_id where k.id = ${firstDeal.id}`;
check("el cierre toma propiedad, monto y oportunidad de la oferta", deal.product_id === id("casa") && Number(deal.amount_cents) === 200_000_000 && deal.lead_id === id("lc"), deal);
check("crea su cuenta por cobrar y la propiedad queda vendida", deal.cobros === 1 && deal.estado === "vendido", deal);
const [lead] = await db`select s.kind, l.product_id from lead l join pipeline_stage s on s.id = l.stage_id where l.id = ${id("lc")}`;
check("su oportunidad pasa a Ganado con la propiedad", lead.kind === "won" && lead.product_id === id("casa"), lead);
const repeated = await owner(closings, "POST", { offerId });
check("la misma oferta no se cierra dos veces", repeated.status === 409, repeated);
await post("segundo cierre", closings, { productId: id("lote"), amountCents: 90_000_000, closedAt: at(-2) });
const after = await wonOf();
check("dos cierres del mismo cliente cuentan dos en Dashboard y reportes", after.tablero === before.tablero + 2 && after.reporte === before.reporte + 2, { before, after });
const paidCharge = await db`select id from charge where closing_id = ${firstDeal.id}`;
await post("abono del cierre", "/api/charges", { chargeId: paidCharge[0].id, monto: 1_000_000, metodo: "Efectivo" });
const seen = await post("cierres", closings, undefined, "GET");
check("el cierre dice cuánto se ha cobrado", seen.closings.find((row) => row.id === firstDeal.id)?.collectedCents === 1_000_000, seen);
const trace = await post("recorrido", `/api/contacts/${id("cc")}/trayecto`, undefined, "GET");
check("los cierres salen en el recorrido del cliente", trace.steps.filter((step) => step.kind === "venta").length === 2, trace.steps);

const advisor = browserSession();
await post("equipo", "/api/settings/team", { name: "Aldo Asesor", email: emailOf("asesor"), password: PASSWORD, role: "member" });
must("entrar asesor", await advisor("/api/auth/sign-in/email", "POST", { email: emailOf("asesor"), password: PASSWORD }));
check("un asesor no ve ni registra ni quita cierres de otro", (await advisor(closings)).status === 404 && (await advisor(closings, "POST", {})).status === 404 && (await advisor(`/api/cierres/${firstDeal.id}`, "DELETE")).status === 404);
check("otro negocio no llega a ellos", (await other(closings)).status === 404 && (await other(`/api/cierres/${firstDeal.id}`, "DELETE")).status === 404);
const [{ id: advisorId }] = await db`select id from "user" where email = ${emailOf("asesor")}`;
await db`insert into contact ${db({ id: id("ca"), organization_id: org, wa_identity: `52664${run}6`, name: "Del asesor", assigned_user_id: advisorId })}`;
const own = `/api/contacts/${id("ca")}/cierres`;
check("un asesor no pone lo que se va a cobrar ni a otro asesor", (await advisor(own, "POST", { earningCents: 100 })).status === 403 && (await advisor(own, "POST", { advisorUserId: ownerId })).status === 403);
check("un asesor sí registra el de su cliente", (await advisor(own, "POST", {})).status === 201);

const [gone] = await db`select count(*)::int as n from payment where organization_id = ${org}`;
await post("quitar cierre", `/api/cierres/${firstDeal.id}`, undefined, "DELETE");
const [still] = await db`select (select count(*)::int from payment where organization_id = ${org}) as pagos, (select voided_by from closing where id = ${firstDeal.id}) as quien, (select closed_at is not null from contact where id = ${id("cc")}) as sigue, (select status from charge where id = ${paidCharge[0].id}) as cobro`;
check("quitarlo conserva lo cobrado, dice quién y deja el otro", still.pagos === gone.n && still.quien === ownerId && still.sigue && still.cobro === "parcial", still);
check("y deja de contar", (await wonOf()).reporte === after.reporte, await wonOf());
const erased = await db`delete from contact where id = ${id("cc")}`.then(() => null, (error) => error);
check("la base no deja borrar a un cliente con cierres", erased?.code === "23503", erased?.message);
const preview = await owner("/api/admin/data-cleanup/preview", "POST", { tables: ["contacts"], allDates: true });
check("Limpieza de datos lo explica antes de borrar", preview.status === 409 && preview.json.error.code === "has_closings", preview);

await db.end();
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);
