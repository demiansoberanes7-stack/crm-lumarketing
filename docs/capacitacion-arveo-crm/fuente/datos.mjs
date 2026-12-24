/**
 * Llena una copia LOCAL del CRM con datos ficticios y la configuración de ARVEO
 * (nombres de módulos, visibilidad, etapas y colores) para tomar las capturas.
 * Nunca se ejecuta contra el sistema real: solo acepta localhost.
 *
 *   APP_BASE_URL=http://localhost:3110 node --env-file=.env datos.mjs [todo|mensajes] [logo.png]
 */
import { readFileSync } from "node:fs";
import sharp from "sharp";
export const BASE = process.env.APP_BASE_URL ?? "http://localhost:3110";
if (!["localhost", "127.0.0.1"].includes(new URL(BASE).hostname)) throw new Error("Solo contra localhost");
export const PASSWORD = "capacitacion-123";
export const EMAILS = { direccion: "direccion@ejemplo.mx", admin: "administracion@ejemplo.mx", ana: "ana@ejemplo.mx", beto: "beto@ejemplo.mx" };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function session() {
  const jar = new Map();
  return async (path, method = "GET", data) => {
    const form = data instanceof FormData;
    const res = await fetch(BASE + path, { method, headers: { origin: BASE, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join("; "), ...(form ? {} : { "content-type": "application/json" }) }, body: data === undefined ? undefined : form ? data : JSON.stringify(data) });
    for (const item of res.headers.getSetCookie()) { const [pair] = item.split(";"); jar.set(pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)); }
    const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch {}
    if (res.status >= 400) console.log("  ERROR", method, path, res.status, text.slice(0, 260));
    return json ?? {};
  };
}

/** Casa dibujada: ninguna foto real aparece en el material. */
const house = (sky, wall, roof) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="900"><rect width="1200" height="900" fill="${sky}"/><circle cx="980" cy="170" r="70" fill="#fff" opacity=".7"/><path d="M0 640 Q300 560 620 640 T1200 620 V900 H0Z" fill="#9dbb8a"/><rect x="300" y="380" width="600" height="330" fill="${wall}"/><path d="M250 390 L600 190 L950 390Z" fill="${roof}"/><rect x="550" y="520" width="110" height="190" rx="6" fill="#5b4636"/><circle cx="640" cy="620" r="7" fill="#e8c26a"/><rect x="360" y="450" width="130" height="110" fill="#cfe6f3" stroke="#fff" stroke-width="10"/><rect x="720" y="450" width="130" height="110" fill="#cfe6f3" stroke="#fff" stroke-width="10"/><path d="M425 450v110M360 505h130M785 450v110M720 505h130" stroke="#fff" stroke-width="7"/><path d="M560 710 L650 710 L760 900 L450 900Z" fill="#d9d2c5"/><circle cx="190" cy="600" r="85" fill="#6f9a63"/><rect x="180" y="670" width="20" height="80" fill="#6b4f3a"/></svg>`)).jpeg({ quality: 88 }).toBuffer();

const day = (n, hour = 17) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };
const ymd = (n) => day(n).slice(0, 10);

export async function seed() {
  const o = session();
  await o("/api/auth/sign-up/email", "POST", { email: EMAILS.direccion, password: PASSWORD, name: "Dirección Demo" });
  await o("/api/auth/organization", "POST", { name: "ARVEO" });
  await o("/api/settings/business", "PUT", { companyName: "ARVEO", timezone: "America/Tijuana", commissionRateBps: 200, contactTypeLabels: { cliente: "Exclusiva", prospecto: "Venta", renta: "Renta" }, phone: "526640000000", email: "contacto@ejemplo.mx", address: "Zona Río, Tijuana, B.C." });
  await o("/api/settings/branding", "PUT", { name: "ARVEO", accent: "#b8963e", currency: "MXN" });
  await o("/api/settings/modules", "PATCH", {
    hidden: ["/agent", "/segmentos", "/modulo-insumos", "/branches", "/broadcasts", "/automations"],
    labels: { "/inicio": "Markitos", "/catalog": "Propiedades", "/balance": "Contabilidad", "/suppliers": "Alianzas", "/hojas": "Estrategias" },
    hideSectionLabels: false, hiddenInboxChannels: ["google_business", "mercado_libre", "comments", "webchat", "tiktok", "instagram"],
    roleVisibility: { "/inbox": "admin", "/suppliers": "admin", "/inicio": "admin", "/balance": "admin", "/lab": "admin", "/inteligencia": "admin" },
  });
  for (const [name, email, role] of [["Administración Demo", EMAILS.admin, "admin"], ["Ana Ejemplo", EMAILS.ana, "member"], ["Beto Ejemplo", EMAILS.beto, "member"]]) await o("/api/settings/team", "POST", { name, email, password: PASSWORD, role });
  const members = (await o("/api/members")).members;
  const uid = (email) => members.find((m) => m.email === email).userId;
  const A = uid(EMAILS.ana), B = uid(EMAILS.beto), D = uid(EMAILS.direccion);

  for (const [name, stages] of [
    ["Clientes", [["Nuevo cliente", "open"], ["En seguimiento", "open"], ["Buscando propiedad", "open"], ["Visita agendada", "qualified"], ["Negociación", "open"], ["Cliente cerrado", "won"], ["Cierre perdido", "lost"]]],
    ["Exclusivas", [["Negociación", "open"], ["Estudio de mercado", "open"], ["Entrega de documentación", "open"], ["Firma de exclusiva", "qualified"], ["Cierre ganado", "won"], ["Cierre perdido", "lost"]]],
  ]) await o("/api/pipelines", "POST", { name, stages: stages.map(([n, kind]) => ({ name: n, kind })) });

  const people = [
    ["Laura Muestra", "526640000101", "prospecto", A, "anuncio"], ["Carlos Prueba", "526640000102", "prospecto", A, "referido"], ["Familia Demo", "526640000103", "cliente", B, "organico"],
    ["Sofía Ficticia", "526640000104", "prospecto", B, "anuncio"], ["Jorge Ensayo", "526640000105", "renta", A, "landing"], ["Marta Simulada", "526640000106", "cliente", A, "conocido"],
    ["Raúl Modelo", "526640000107", "prospecto", B, "anuncio"], ["Elena Práctica", "526640000108", "prospecto", A, "organico"],
  ];
  const stages = (await o("/api/pipeline/stages")).stages ?? [];
  const contacts = [];
  for (const [i, [name, phone, tipo, assignedUserId, source]] of people.entries()) {
    const j = await o("/api/contacts", "POST", { name, phone, tipo, assignedUserId, source, isCustomer: i % 3 === 2 || undefined });
    contacts.push(j.contact?.id ?? j.contactId ?? j.id);
  }
  const board = await o("/api/pipeline/board");
  const open = stages.filter((s) => s.kind !== "lost");
  for (const [i, lead] of (board.leads ?? []).entries()) await o(`/api/pipeline/leads/${lead.id}`, "PATCH", { stageId: open[i % open.length].id });

  const homes = [
    ["Casa Jardín Demo", 265000000, "Venta", "Playas de Tijuana", "3", "2", "120", "145", A, ["#bfe0ee", "#f2e6d0", "#a3522f"]],
    ["Departamento Mirador Demo", 1850000, "Renta", "Zona Río, Tijuana", "2", "2", "", "88", B, ["#d7d3ef", "#ffffff", "#4c5a73"]],
    ["Casa Los Pinos Demo", 189000000, "Venta", "Otay, Tijuana", "2", "1", "98", "82", A, ["#fbe3c0", "#dfe8d4", "#59704a"]],
    ["Residencia Costa Demo", 540000000, "Venta", "Rosarito", "4", "3", "300", "280", B, ["#b9e3df", "#faf6ee", "#b8963e"]],
  ];
  const products = [];
  for (const [name, price, op, place, rooms, baths, land, built, assignedUserId, colors] of homes) {
    const id = (await o("/api/catalog", "POST", { name, tipo: "inmueble", price, assignedUserId, shortDescription: "Propiedad de ejemplo creada para la capacitación.", description: "Propiedad ficticia con espacios amplios, buena iluminación y acceso rápido a servicios.", caracteristicas: { Operación: op, Ubicación: place, Ciudad: "Tijuana", Recámaras: rooms, Baños: baths, ...(land ? { "Superficie de terreno": land } : {}), "Superficie de construcción": built, "m²": built, Estacionamiento: "2" } })).product?.id;
    products.push(id);
    const form = new FormData(); form.append("file", new Blob([await house(...colors)], { type: "image/jpeg" }), "casa.jpg");
    await o(`/api/catalog/${id}/images`, "POST", form);
  }
  const quote = (c, items, extra = {}) => o("/api/quotes", "POST", { contactId: contacts[c], items, validDays: 15, taxRate: 16, notes: "Cotización de ejemplo.", ...extra });
  await quote(0, [{ name: "Avalúo comercial", description: "Visita y reporte", quantity: 1, unitPrice: 450000 }, { name: "Sesión de fotografía", quantity: 1, unitPrice: 280000 }]);
  await quote(2, [{ name: "Gestión de documentación", quantity: 1, unitPrice: 650000 }], { discountType: "percentage", discountValue: 10 });
  await quote(5, [{ name: "Paquete de promoción", description: "Fotos, video y publicación", quantity: 1, unitPrice: 980000 }]);

  const task = (title, assigneeId, due, prioridad, estado, path = "/api/tareas") => o(path, "POST", { title, assigneeId, dueDate: day(due), prioridad, ...(estado ? { estado } : {}) });
  await task("Llamar a Laura Muestra para confirmar visita", A, 0, "alta"); await task("Pedir identificación a Familia Demo", B, -2, "alta");
  await task("Publicar fotos de Casa Jardín Demo", A, 1, "media"); await task("Enviar opciones de renta a Jorge Ensayo", A, 3, "baja"); await task("Revisar contrato de Marta Simulada", D, 2, "media");
  const proj = async (name, c, user, s, e, prioridad, tasks) => { const j = await o("/api/projects", "POST", { name, contactId: contacts[c], assignedUserId: user, startDate: ymd(s), endDate: ymd(e), prioridad, riesgo: "bajo" }); const id = j.projectId ?? j.id ?? j.project?.id; for (const [i, t] of tasks.entries()) await task(t, user, i + 1, "media", null, `/api/projects/${id}/tasks`); return id; };
  await proj("Venta de Casa Jardín Demo", 5, A, -10, 30, "alta", ["Reunir escrituras", "Sesión de fotos", "Publicar en la web"]);
  await proj("Compra de Familia Demo", 2, B, -5, 45, "media", ["Precalificar crédito", "Agendar visitas"]);

  const { slots = [] } = await o(`/api/calendar/availability?from=${ymd(1)}&to=${ymd(6)}`);
  const byDay = Map.groupBy(slots, (s) => s.dayIso); let n = 0;
  for (const list of byDay.values()) { const [title, c, user, location, activityType] = [["Visita a Casa Jardín Demo", 0, A, "Playas de Tijuana", "cita"], ["Firma de exclusiva", 5, A, "Oficina", "cita"], ["Llamada de seguimiento", 3, B, "Teléfono", "cita"], ["Capacitación del equipo", null, D, "Oficina", "capacitacion"], ["Entrega de documentos", 2, B, "Oficina", "cita"]][n] ?? []; if (!title) break; await o("/api/bookings", "POST", { kind: "session", activityType, startUtc: list[Math.min(2 + n, list.length - 1)].startUtc, title, contactId: c === null ? null : contacts[c], assignedUserId: user, location, durationMinutes: 60, notes: "Cita de ejemplo." }); n += 1; }

  for (const [name, category, contactName] of [["Notaría Ejemplo 1", "Notaría", "Lic. Demo"], ["Fotografía Muestra", "Fotografía", "Pablo Demo"], ["Créditos Prueba", "Financiamiento", "Inés Demo"]]) await o("/api/suppliers", "POST", { name, category, contactName, phone: "526640000200", email: "alianza@ejemplo.mx", rating: 5 });
  for (const [monto, metodo, notas] of [[450000, "transferencia", "Anticipo de avalúo"], [980000, "efectivo", "Paquete de promoción"]]) await o("/api/charges", "POST", { monto, metodo, notas, contactId: contacts[5], fecha: day(-3) });
  for (const [descripcion, categoria, monto] of [["Anuncios del mes", "publicidad", 350000], ["Internet de oficina", "servicios", 80000]]) await o("/api/expenses", "POST", { descripcion, categoria, monto, metodo: "tarjeta", fecha: day(-4) });
  await o("/api/debts", "POST", { concept: "Equipo de cómputo", creditor: "Tienda Ejemplo", originalAmount: 2400000, paymentAmount: 200000, startDate: ymd(-30), nextPaymentDate: ymd(5), dueDate: ymd(330), frequency: "monthly", totalPayments: 12 });
  await o("/api/rentas/contratos", "POST", { inventoryId: products[1], contactId: contacts[4], tenantName: "Jorge Ensayo", monthlyRent: 1850000, deposit: 1850000, startDate: ymd(-20), endDate: ymd(345), paymentDay: 5, assignedUserId: B });
  for (const [title, user] of [["Expediente Marta Simulada", A], ["Expediente Familia Demo", B]]) await o("/api/expedientes", "POST", { title, assignedUserId: user });
  await o("/api/contratos", "POST", { title: "Exclusiva Marta Simulada", campos: { propietario: "Marta Simulada" }, contactId: contacts[5] });
  const sheet = (name, rows) => ({ id: Math.random().toString(36).slice(2, 10), name, rows: 30, cols: 8, data: rows, columns: [{ width: 220 }, { width: 140 }, { width: 140 }], heights: {}, merges: {}, comments: {}, styles: { A1: "font-weight: bold", B1: "font-weight: bold", C1: "font-weight: bold" }, freeze: 1, filters: false });
  await o("/api/hojas", "POST", { name: "Plan de promoción", content: { sheets: [sheet("Enero", [["Actividad", "Responsable", "Costo"], ["Video de recorrido", "Ana", 2500], ["Volantes por zona", "Beto", 1200], ["Anuncio en redes", "Ana", 3000], ["Total", null, "=SUM(C2:C4)"]])] } });

  return o;
}

/** Segunda parte: logotipo y mensajes (el simulador de WhatsApp tarda en arrancar). */
export async function seedInbox(logoPath) {
  const o = session();
  await o("/api/auth/sign-in/email", "POST", { email: EMAILS.direccion, password: PASSWORD });
  if (logoPath) { const form = new FormData(); form.append("file", new Blob([readFileSync(logoPath)], { type: "image/png" }), "logo.png"); await o("/api/settings/business/logo", "POST", form); }
  const people = [["Raúl Modelo", "526640000107"], ["Sofía Ficticia", "526640000104"], ["Jorge Ensayo", "526640000105"], ["Laura Muestra", "526640000101"]];
  await o("/api/agent/profile", "PUT", { enabled: false });
  const PN = "PN-CAPACITACION";
  await o("/api/settings/whatsapp", "PUT", { wabaId: "WABA-CAPACITACION", phoneNumberId: PN, token: "token-de-ejemplo" });
  const msg = async (i, text) => { await o("/api/dev/wa-mock/inbound", "POST", { phoneNumberId: PN, from: people[i][1], name: people[i][0], text, waMessageId: `wamid.cap.${i}.${Date.now()}` }); await sleep(500); };
  await msg(0, "Buenas tardes, ¿aceptan crédito Infonavit?"); await msg(1, "¿Me pueden mandar la ubicación?");
  await msg(2, "Hola, busco departamento en renta en Zona Río."); await msg(3, "Hola, vi la Casa Jardín Demo. ¿Sigue disponible?");
  await sleep(1500);
  const conv = async (name) => (await o("/api/conversations")).conversations?.find((c) => c.contact.name === name);
  const laura = await conv("Laura Muestra");
  if (laura) { await o(`/api/conversations/${laura.id}/messages`, "POST", { type: "text", text: "Hola, Laura. Sí, sigue disponible. ¿Le gustaría visitarla esta semana?" }); await sleep(700); await msg(3, "Sí, el viernes por la tarde me queda bien."); }
  console.log("listo", { conversación: Boolean(laura) });
}
if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv[2] !== "mensajes") await seed();
  await seedInbox(process.argv[3]);
}
