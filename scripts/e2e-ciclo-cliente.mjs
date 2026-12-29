/**
 * E2E del ciclo del cliente: que las cifras cuenten solo lo que existe.
 *
 * Ofertas sin cliente ni propiedad fuera de los totales y costos según su
 * vigencia. La app debe correr en localhost con ALLOW_SIGNUP=true, y este guion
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
  return async (path, method = "GET", data) => {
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

void ownerId;
await db.end();
console.log(failures ? `\n${failures} fallas` : "\nTodo bien");
process.exit(failures ? 1 : 0);
