#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";

const base = (process.env.APP_BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const ownerEmail = process.env.SEED_OWNER_EMAIL ?? "demo@lumark.mx";
const ownerPassword = process.env.SEED_OWNER_PASSWORD ?? "Lumark2026!";
const advisorEmail = process.env.SEED_ADVISOR_EMAIL ?? "asesor@lumark.mx";
const advisorPassword = process.env.SEED_ADVISOR_PASSWORD ?? "Lumark2026!";
const assetsDir = process.env.SEED_ASSETS_DIR ?? join(process.cwd(), "..", "frontend-lumark", "src", "assets", "images");

let ownerCookie = "";
let advisorCookie = "";
let ownerId = "";
let advisorId = "";
let created = 0;
let skipped = 0;
const warnings = [];

const properties = [
  {
    code: "LUM-101",
    type: "casa",
    address: "Av. Del Pacífico 245, Playas de Tijuana",
    city: "Tijuana",
    neighborhood: "Playas de Tijuana",
    areaM2: 220,
    bedrooms: 3,
    bathrooms: 2.5,
    parking: 2,
    description: "Casa remodelada a dos cuadras de la playa, con terraza, cocina integral y acabados de lujo. Lista para escriturar.",
    coordinates: { lat: 32.5345, lng: -117.1234 },
    listing: { operation: "venta", priceCents: 485000000, currency: "MXN" },
    images: ["casa_residencial_tijuana_1795155463340.jpg", "interior_moderno_ensenada_1795155463459.jpg"],
    advisor: true,
  },
  {
    code: "LUM-102",
    type: "departamento",
    address: "Blvd. Sánchez Taboada 1050, Zona Río",
    city: "Tijuana",
    neighborhood: "Zona Río",
    areaM2: 95,
    bedrooms: 2,
    bathrooms: 2,
    parking: 1,
    description: "Departamento en torre con amenidades: alberca, gimnasio y seguridad 24/7. Excelente ubicación cerca de oficinas y restaurantes.",
    coordinates: { lat: 32.5237, lng: -117.0161 },
    listing: { operation: "renta", priceCents: 1850000, currency: "MXN" },
    images: ["depto_playas_tijuana_1795155463218.jpg"],
    advisor: false,
  },
  {
    code: "LUM-103",
    type: "casa",
    address: "Calle José María Larroque 812, Chapultepec",
    city: "Tijuana",
    neighborhood: "Chapultepec",
    areaM2: 180,
    bedrooms: 3,
    bathrooms: 2.5,
    parking: 2,
    description: "Casa familiar con jardín, cuarto de servicio y estacionamiento para dos autos. A cinco minutos de la garita de Otay.",
    coordinates: { lat: 32.5102, lng: -117.0185 },
    listing: { operation: "renta", priceCents: 2800000, currency: "MXN" },
    images: ["interior_moderno_ensenada_1795155463459.jpg", "casa_residencial_tijuana_1795155463340.jpg"],
    advisor: true,
  },
  {
    code: "LUM-104",
    type: "terreno",
    address: "Carretera Ensenada-Tecate km 12, Valle de Guadalupe",
    city: "Ensenada",
    neighborhood: "Valle de Guadalupe",
    areaM2: 500,
    bedrooms: 0,
    bathrooms: 0,
    parking: 0,
    description: "Terreno plano con vista al valle, ideal para desarrollo residencial o proyecto boutique. Con acceso pavimentado y servicios en la calle.",
    coordinates: { lat: 32.0503, lng: -116.6198 },
    listing: { operation: "venta", priceCents: 195000000, currency: "MXN" },
    images: ["terreno_costero_rosarito_1795155463007.jpg"],
    advisor: false,
  },
  {
    code: "LUM-105",
    type: "local",
    address: "Av. Revolución 1420, Centro",
    city: "Tijuana",
    neighborhood: "Centro",
    areaM2: 120,
    bedrooms: 0,
    bathrooms: 2,
    parking: 2,
    description: "Local comercial sobre avenida principal con vitrina, área de venta y bodega. Alto flujo peatonal y vehicular.",
    coordinates: { lat: 32.5321, lng: -117.0381 },
    listing: { operation: "renta", priceCents: 3200000, currency: "MXN" },
    images: ["local_comercial_mexicali_1795155463713.jpg"],
    advisor: false,
  },
  {
    code: "LUM-106",
    type: "departamento",
    address: "Paseo Playas de Tijuana 180, Torre Mar",
    city: "Rosarito",
    neighborhood: "Playas de Rosarito",
    areaM2: 110,
    bedrooms: 2,
    bathrooms: 2,
    parking: 1,
    description: "Departamento frente al mar con vista panorámica, cocina equipada y acceso a club de playa. Precio en dólares.",
    coordinates: { lat: 32.3347, lng: -117.0567 },
    listing: { operation: "venta", priceCents: 18500000, currency: "USD" },
    images: ["depto_playas_tijuana_1795155463218.jpg", "interior_moderno_ensenada_1795155463459.jpg"],
    advisor: true,
  },
  {
    code: "LUM-107",
    type: "casa",
    address: "Paseo de los Olivos 320, Valle de las Palmas",
    city: "Tijuana",
    neighborhood: "Valle de las Palmas",
    areaM2: 280,
    bedrooms: 4,
    bathrooms: 3.5,
    parking: 3,
    description: "Residencia nueva en fraccionamiento privado con casa club, áreas verdes y vigilancia. Acabados premium y paneles solares.",
    coordinates: { lat: 32.4851, lng: -116.9341 },
    listing: { operation: "venta", priceCents: 675000000, currency: "MXN" },
    images: ["casa_residencial_tijuana_1795155463340.jpg", "interior_moderno_ensenada_1795155463459.jpg"],
    advisor: false,
  },
  {
    code: "LUM-108",
    type: "departamento",
    address: "Calle 8va 2150, Cacho",
    city: "Tijuana",
    neighborhood: "Cacho",
    areaM2: 62,
    bedrooms: 1,
    bathrooms: 1,
    parking: 1,
    description: "Departamento luminoso y amueblado en zona céntrica. Ideal para profesionista o pareja. Incluye servicio de agua y mantenimiento.",
    coordinates: { lat: 32.5249, lng: -117.0302 },
    listing: { operation: "renta", priceCents: 1250000, currency: "MXN" },
    images: ["depto_playas_tijuana_1795155463218.jpg"],
    advisor: true,
  },
];

const leads = [
  {
    name: "Ana Sofía Torres",
    phone: "526641234501",
    email: "ana.torres@example.mx",
    propertyCode: "LUM-101",
    stageKey: "oferta",
    amountCents: 465000000,
    currency: "MXN",
    priority: "alta",
    notes: "Compradora precalificada con crédito hipotecario aprobado. Busca casa con terraza cerca del mar.",
  },
  {
    name: "Carlos Mendoza",
    phone: "526641234502",
    email: "carlos.mendoza@example.mx",
    propertyCode: "LUM-102",
    stageKey: "visita_agendada",
    amountCents: 1850000,
    currency: "MXN",
    priority: "media",
    notes: "Renta para pareja, trabaja en Zona Río. Pidió ver el departamento esta semana.",
  },
  {
    name: "Laura Jiménez",
    phone: "526641234503",
    email: "laura.jimenez@example.mx",
    propertyCode: "LUM-103",
    stageKey: "visita_realizada",
    amountCents: 2800000,
    currency: "MXN",
    priority: "alta",
    notes: "Familia de cuatro integrantes, busca casa con jardín y cuarto de servicio. Ya visitó la propiedad.",
  },
  {
    name: "Roberto Salgado",
    phone: "526641234504",
    email: "roberto.salgado@example.mx",
    propertyCode: "LUM-104",
    stageKey: "contactado",
    amountCents: 185000000,
    currency: "MXN",
    priority: "media",
    notes: "Inversionista interesado en terreno para desarrollo de cabañas en Valle de Guadalupe.",
  },
  {
    name: "Daniela Ruiz",
    phone: "526641234505",
    email: "daniela.ruiz@example.mx",
    propertyCode: "LUM-105",
    stageKey: "nuevo",
    amountCents: 3200000,
    currency: "MXN",
    priority: "baja",
    notes: "Busca local para cafetería. Aún define presupuesto y ubicación.",
  },
  {
    name: "Miguel Ángel Paredes",
    phone: "526641234506",
    email: "miguel.paredes@example.mx",
    propertyCode: "LUM-106",
    stageKey: "oferta",
    amountCents: 18000000,
    currency: "USD",
    priority: "alta",
    notes: "Comprador extranjero, busca departamento frente al mar para renta vacacional.",
  },
  {
    name: "Fernanda Castillo",
    phone: "526641234507",
    email: "fernanda.castillo@example.mx",
    propertyCode: "LUM-107",
    stageKey: "cerrado_ganado",
    amountCents: 650000000,
    currency: "MXN",
    priority: "alta",
    notes: "Cierre exitoso de casa en Valle de las Palmas. Crédito aprobado y escrituración en proceso.",
  },
  {
    name: "Jorge Nuño",
    phone: "526641234508",
    email: "jorge.nuno@example.mx",
    propertyCode: "LUM-108",
    stageKey: "perdido",
    amountCents: 1250000,
    currency: "MXN",
    priority: "baja",
    notes: "Eligió otra opción por precio. Conservar para seguimiento en seis meses.",
  },
  {
    name: "Patricia Vega",
    phone: "526641234509",
    email: "patricia.vega@example.mx",
    propertyCode: "LUM-101",
    stageKey: "visita_agendada",
    amountCents: 485000000,
    currency: "MXN",
    priority: "media",
    notes: "Segunda compradora interesada en Playas. Visita programada para conocer la casa.",
  },
  {
    name: "Luis Enrique Ortiz",
    phone: "526641234510",
    email: "luis.ortiz@example.mx",
    propertyCode: "LUM-102",
    stageKey: "contactado",
    amountCents: 1850000,
    currency: "MXN",
    priority: "media",
    notes: "Solicita informes de renta y requisitos. Se le compartió ficha por WhatsApp.",
  },
];

function log(message) {
  console.log(message);
}

function warn(message, detail) {
  const text = detail ? `${message}: ${JSON.stringify(detail).slice(0, 300)}` : message;
  warnings.push(text);
  console.warn(`  ! ${text}`);
}

function requireOk(result, label) {
  if (result.status < 200 || result.status >= 300) {
    throw new Error(`${label} (${result.status}): ${JSON.stringify(result.data).slice(0, 500)}`);
  }
  return result.data;
}

async function signIn(email, password) {
  const response = await fetch(`${base}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { origin: base, "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(`No se pudo iniciar sesión con ${email} (${response.status}): ${JSON.stringify(data).slice(0, 300)}`);
  }
  const cookie = response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  if (!cookie) throw new Error(`El inicio de sesión de ${email} no devolvió cookie`);
  return { cookie, userId: data?.user?.id ?? "" };
}

async function api(path, { method = "GET", body, form, cookie = ownerCookie, headers = {} } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      origin: base,
      ...(cookie ? { cookie } : {}),
      ...(form ? {} : body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: form ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  const data = await response.json().catch(() => null);
  return { status: response.status, data };
}

async function loadImage(fileName) {
  const bytes = await readFile(join(assetsDir, fileName));
  return new File([bytes], basename(fileName), { type: "image/jpeg" });
}

function minimalPdf(text) {
  const escaped = text.replace(/[()\\]/g, "\\$&");
  const content = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`;
  const objects = [
    "1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj",
    "2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj",
    "3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >> endobj",
    "4 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj",
    `5 0 obj << /Length ${content.length} >> stream\n${content}\nendstream endobj`,
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [];
  for (const object of objects) {
    offsets.push(pdf.length);
    pdf += `${object}\n`;
  }
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer << /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf, "utf8");
}

async function ensureCalendar() {
  const weeklyHours = {
    mon: [{ start: "09:00", end: "18:00" }],
    tue: [{ start: "09:00", end: "18:00" }],
    wed: [{ start: "09:00", end: "18:00" }],
    thu: [{ start: "09:00", end: "18:00" }],
    fri: [{ start: "09:00", end: "18:00" }],
    sat: [{ start: "09:00", end: "14:00" }],
    sun: [],
  };
  const payload = { weeklyHours, slotMinutes: 60, bufferMinutes: 0, minNoticeHours: 0, maxDaysAhead: 60, timezone: "America/Mexico_City" };
  const business = await api("/api/calendar/settings", { method: "PUT", body: payload });
  if (business.status !== 200) throw new Error(`No se pudo configurar la agenda (${business.status}): ${JSON.stringify(business.data)}`);
  const personal = await api("/api/calendar/settings", { method: "PUT", body: payload, cookie: advisorCookie });
  if (personal.status !== 200) warn("No se pudo configurar la agenda personal del asesor", personal.data);
}

async function main() {
  log(`Seed Lumark Propiedades → ${base}`);
  const ownerSession = await signIn(ownerEmail, ownerPassword);
  ownerCookie = ownerSession.cookie;
  ownerId = ownerSession.userId;
  const advisorSession = await signIn(advisorEmail, advisorPassword);
  advisorCookie = advisorSession.cookie;
  advisorId = advisorSession.userId;
  log(`  Sesión owner ${ownerEmail} (${ownerId})`);
  log(`  Sesión asesora ${advisorEmail} (${advisorId})`);

  const board = requireOk(await api("/api/pipeline/board"), "tablero");
  const stageByKey = new Map(board.stages.filter((stage) => stage.pipelineKey === "inmobiliario").map((stage) => [stage.stageKey, stage]));
  for (const key of ["nuevo", "contactado", "visita_agendada", "visita_realizada", "oferta", "cerrado_ganado", "perdido"]) {
    if (!stageByKey.has(key)) throw new Error(`Falta la etapa inmobiliaria ${key}`);
  }
  const leadByPhone = new Map(board.leads.map((lead) => [lead.contact.phone, lead]));
  log(`  Etapas inmobiliarias listas (${stageByKey.size})`);

  await ensureCalendar();
  log("  Agenda configurada");

  const inventory = requireOk(await api("/api/propiedades?limit=200"), "inventario");
  const propertyByCode = new Map(inventory.properties.map((property) => [property.code, property]));
  const propertyIds = new Map();

  for (const spec of properties) {
    let property = propertyByCode.get(spec.code);
    if (!property) {
      const result = await api("/api/propiedades", {
        method: "POST",
        body: {
          property: {
            code: spec.code,
            type: spec.type,
            address: spec.address,
            city: spec.city,
            neighborhood: spec.neighborhood,
            areaM2: spec.areaM2,
            bedrooms: spec.bedrooms,
            bathrooms: spec.bathrooms,
            parking: spec.parking,
            description: spec.description,
            coordinates: spec.coordinates,
          },
          listing: spec.listing,
        },
      });
      if (result.status === 409) {
        const retry = requireOk(await api("/api/propiedades?limit=200"), "inventario");
        property = retry.properties.find((item) => item.code === spec.code);
        if (!property) throw new Error(`La propiedad ${spec.code} existe pero no se pudo leer`);
      } else {
        const data = requireOk(result, `crear ${spec.code}`);
        property = requireOk(await api(`/api/propiedades/${data.id}`), `leer ${spec.code}`).property;
        created += 1;
        log(`  + Propiedad ${spec.code}`);
      }
    } else {
      skipped += 1;
      log(`  = Propiedad ${spec.code}`);
    }
    propertyIds.set(spec.code, property.id);

    const listing = property.listings.find((item) => item.operation === spec.listing.operation);
    if (!listing) throw new Error(`La propiedad ${spec.code} no tiene publicación de ${spec.listing.operation}`);
    if (listing.status === "borrador") {
      const activated = await api(`/api/publicaciones/${listing.id}/estado`, {
        method: "PATCH",
        body: { expectedStatus: "borrador", status: "activa", reason: null },
      });
      if (activated.status !== 200) warn(`No se pudo activar ${spec.code}`, activated.data);
      else log(`    publicación ${spec.listing.operation} activa`);
    }

    if (property.photos.length === 0) {
      for (const image of spec.images) {
        try {
          const form = new FormData();
          form.append("file", await loadImage(image));
          form.append("altText", `${spec.code} · ${spec.address}`);
          const uploaded = await api(`/api/propiedades/${property.id}/fotos`, { method: "POST", form });
          if (uploaded.status !== 201) warn(`No se pudo subir foto a ${spec.code}`, uploaded.data);
        } catch (error) {
          warn(`No se encontró la imagen ${image}`, String(error));
        }
      }
      log(`    fotos cargadas`);
    }

    if (spec.advisor && !property.assignments.some((assignment) => assignment.userId === advisorId)) {
      const assigned = await api(`/api/propiedades/${property.id}/asignaciones`, { method: "POST", body: { userId: advisorId } });
      if (assigned.status !== 201 && assigned.status !== 200) warn(`No se pudo asignar ${spec.code}`, assigned.data);
      else log(`    asignada a la asesora`);
    }
  }

  const parts = requireOk(await api("/api/partes?limit=200"), "partes").partes;
  const partByName = new Map(parts.map((parte) => [parte.name, parte]));
  const partSpecs = [
    { name: "María Fernanda López", kind: "fisica", rfc: "LOFM850312AB1", curp: "LOFM850312MBCPZR08" },
    { name: "Jorge Alberto Ramírez", kind: "fisica", rfc: "RAJA780921CD2", curp: "RAJA780921HBCMJR09" },
    { name: "Inmobiliaria Costa Azul SA de CV", kind: "moral", rfc: "ICA210415XYZ" },
  ];
  for (const spec of partSpecs) {
    if (partByName.has(spec.name)) {
      skipped += 1;
      continue;
    }
    const result = await api("/api/partes", { method: "POST", body: spec });
    if (result.status === 201) {
      partByName.set(spec.name, result.data.parte);
      created += 1;
      log(`  + Titular ${spec.name}`);
    } else {
      warn(`No se pudo crear la parte ${spec.name}`, result.data);
    }
  }

  const owners = [
    ["LUM-101", "María Fernanda López", 100],
    ["LUM-103", "Jorge Alberto Ramírez", 100],
    ["LUM-104", "Inmobiliaria Costa Azul SA de CV", 100],
    ["LUM-107", "María Fernanda López", 50],
    ["LUM-107", "Jorge Alberto Ramírez", 50],
  ];
  for (const [code, name, percent] of owners) {
    const part = partByName.get(name);
    if (!part) continue;
    const result = await api(`/api/propiedades/${propertyIds.get(code)}/titulares`, {
      method: "POST",
      body: { parteId: part.id, ownershipPercent: percent },
    });
    if (result.status !== 201 && result.status !== 200) warn(`No se pudo titular ${code}`, result.data);
  }

  const contacts = requireOk(await api("/api/contacts"), "contactos").contacts;
  const existingPhones = new Set(contacts.map((contact) => contact.phone));
  const contactIds = new Map();
  const leadIds = new Map();
  for (const spec of leads) {
    const existingLead = leadByPhone.get(spec.phone);
    let leadId = existingLead?.id ?? "";
    let currentStageKey = existingLead?.stageKey ?? "";
    if (existingPhones.has(spec.phone)) {
      skipped += 1;
      log(`  = Prospecto ${spec.name}`);
      if (leadId) {
        leadIds.set(spec.name, leadId);
        if (existingLead.contactId) contactIds.set(spec.name, existingLead.contactId);
      }
      if (!leadId || currentStageKey === spec.stageKey) continue;
    } else {
      const result = await api("/api/contacts", {
        method: "POST",
        body: {
          name: spec.name,
          phone: spec.phone,
          email: spec.email,
          notes: spec.notes,
          source: "referido",
          medium: "red_social",
          mediumDetail: "whatsapp",
          stageId: stageByKey.get("nuevo").id,
          pipelineKey: "inmobiliario",
          propertyId: propertyIds.get(spec.propertyCode),
          advisorUserId: advisorId,
          amountCents: spec.amountCents,
          currency: spec.currency,
        },
      });
      if (result.status !== 201) {
        warn(`No se pudo crear el prospecto ${spec.name}`, result.data);
        continue;
      }
      const contactId = result.data.contact.id;
      leadId = result.data.lead.id;
      currentStageKey = "nuevo";
      contactIds.set(spec.name, contactId);
      leadIds.set(spec.name, leadId);
      created += 1;
    }

    const order = ["nuevo", "contactado", "visita_agendada", "visita_realizada", "oferta"];
    const target = spec.stageKey === "cerrado_ganado" ? order.length - 1 : order.indexOf(spec.stageKey);
    const start = Math.max(0, order.indexOf(currentStageKey));
    for (let index = start + 1; index <= target; index++) {
      const moved = await api(`/api/leads/${leadId}/avanzar`, { method: "POST", body: { toStageKey: order[index] } });
      if (moved.status !== 200) warn(`No se pudo mover ${spec.name} a ${order[index]}`, moved.data);
    }
    if (spec.stageKey === "cerrado_ganado" && currentStageKey !== "cerrado_ganado") {
      const won = await api(`/api/leads/${leadId}/ganar`, { method: "POST" });
      if (won.status !== 200) warn(`No se pudo cerrar ${spec.name}`, won.data);
    }
    if (spec.stageKey === "perdido" && currentStageKey !== "perdido") {
      const lost = await api(`/api/leads/${leadId}/perder`, { method: "POST", body: { lossReason: "precio", lossNote: "Eligió otra opción por precio" } });
      if (lost.status !== 200) warn(`No se pudo marcar perdido ${spec.name}`, lost.data);
    }
    log(`  + Prospecto ${spec.name} → ${spec.stageKey}`);
  }

  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
  const existingVisits = requireOk(await api("/api/visitas"), "visitas").visitas;
  const visitedLeadIds = new Set(existingVisits.map((visita) => visita.leadId).filter(Boolean));
  const availability = await api(`/api/calendar/availability?from=${from}&to=${to}&durationMinutes=60&userId=${encodeURIComponent(advisorId)}`);
  const slots = availability.data?.slots ?? [];
  if (slots.length === 0) {
    warn("No hay huecos disponibles para agendar visitas", availability.data);
  } else {
    const visitSpecs = [
      { name: "Carlos Mendoza", slot: 0, complete: false },
      { name: "Laura Jiménez", slot: 1, complete: false },
      { name: "Patricia Vega", slot: 2, complete: false },
    ];
    for (const visit of visitSpecs) {
      const leadId = leadIds.get(visit.name);
      const spec = leads.find((item) => item.name === visit.name);
      if (!leadId || !spec || !slots[visit.slot]) continue;
      if (visitedLeadIds.has(leadId)) {
        skipped += 1;
        log(`  = Visita ${visit.name}`);
        continue;
      }
      const result = await api("/api/visitas", {
        method: "POST",
        body: {
          propertyId: propertyIds.get(spec.propertyCode),
          leadId,
          advisorUserId: advisorId,
          kind: "visita",
          scheduledAt: slots[visit.slot].startUtc,
          durationMinutes: 60,
          notes: `Visita de ${visit.name} · ${spec.propertyCode}`,
        },
      });
      if (result.status !== 201) {
        warn(`No se pudo agendar la visita de ${visit.name}`, result.data);
        continue;
      }
      created += 1;
      const visitId = result.data.id;
      const approved = await api(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "aprobada", reason: null } });
      if (approved.status !== 200) warn(`No se pudo aprobar la visita de ${visit.name}`, approved.data);
      if (visit.complete) {
        const completed = await api(`/api/visitas/${visitId}/estado`, { method: "PATCH", body: { status: "completada", reason: null } });
        if (completed.status !== 200) warn(`No se pudo completar la visita de ${visit.name}`, completed.data);
      }
      log(`  + Visita ${visit.name}`);
    }
  }

  const contracts = requireOk(await api("/api/rentas/contratos"), "contratos").contracts;
  const existingContract = contracts.find((contract) => contract.tenantName === "Laura Jiménez");
  let contractId = existingContract?.id ?? "";
  if (!contractId) {
    const property = requireOk(await api(`/api/propiedades/${propertyIds.get("LUM-103")}`), "propiedad de renta").property;
    const listing = property.listings.find((item) => item.operation === "renta" && item.status === "activa");
    if (!listing) throw new Error("LUM-103 no tiene publicación de renta activa para el contrato");
    const result = await api("/api/rentas/contratos", {
      method: "POST",
      headers: { "Idempotency-Key": "seed-contrato-lum-103" },
      body: {
        propertyId: property.id,
        listingId: listing.id,
        tenantContactId: contactIds.get("Laura Jiménez") ?? null,
        tenantName: "Laura Jiménez",
        tenantPhone: "526641234503",
        tenantEmail: "laura.jimenez@example.mx",
        advisorUserId: advisorId,
        monthlyRentCents: 2800000,
        depositCents: 2800000,
        currency: "MXN",
        paymentDay: 5,
        startDate: "2026-11-15",
        endDate: "2027-11-14",
        notes: "Contrato demo Lumark Propiedades",
      },
    });
    if (result.status === 201 || result.status === 200) {
      contractId = result.data.contractId;
      created += 1;
      log(`  + Contrato de renta LUM-103`);
      if (result.data.initialChargeId) {
        const paid = await api(`/api/rentas/cobros/${result.data.initialChargeId}/pagar`, {
          method: "POST",
          headers: { "Idempotency-Key": "seed-pago-renta-dic-2026" },
          body: { method: "spei", reference: "TRANSFERENCIA DEMO" },
        });
        if (paid.status !== 201 && paid.status !== 200) warn("No se pudo registrar el pago inicial", paid.data);
        else log("    pago de renta registrado");
      }
      if (result.data.depositChargeId) {
        const paidDeposit = await api(`/api/rentas/cobros/${result.data.depositChargeId}/pagar`, {
          method: "POST",
          headers: { "Idempotency-Key": "seed-pago-deposito-lum-103" },
          body: { method: "spei", reference: "DEPOSITO DEMO" },
        });
        if (paidDeposit.status !== 201 && paidDeposit.status !== 200) warn("No se pudo registrar el depósito", paidDeposit.data);
      }
      const nextMonth = await api(`/api/rentas/contratos/${contractId}/cobros`, { method: "POST", body: { periodKey: "2026-12" } });
      if (nextMonth.status !== 201 && nextMonth.status !== 200) warn("No se pudo emitir el cobro de diciembre", nextMonth.data);
    } else {
      warn("No se pudo crear el contrato de renta", result.data);
    }
  } else {
    skipped += 1;
    log("  = Contrato de renta LUM-103");
  }

  const expedientes = requireOk(await api("/api/expedientes"), "expedientes").expedientes;
  const expedienteByTitle = new Map(expedientes.map((expediente) => [expediente.title, expediente]));
  const expedienteSpecs = [
    { title: "Expediente venta LUM-101", scope: "propiedad", propertyId: propertyIds.get("LUM-101"), advisorUserId: advisorId, docs: [["Escritura LUM-101.pdf", "escritura"], ["Identificación propietario.pdf", "identificacion"]] },
    { title: "Expediente venta LUM-107", scope: "propiedad", propertyId: propertyIds.get("LUM-107"), advisorUserId: advisorId, docs: [["Escritura LUM-107.pdf", "escritura"], ["Comprobante de domicilio.pdf", "comprobante"]] },
    { title: "Expediente arrendamiento LUM-103", scope: "contrato", contractId, advisorUserId: advisorId, docs: [["Contrato de arrendamiento LUM-103.pdf", "contrato"], ["Identificación inquilino.pdf", "identificacion"]] },
    { title: "Expediente cliente Ana Sofía Torres", scope: "cliente", contactId: contactIds.get("Ana Sofía Torres"), advisorUserId: advisorId, docs: [["Identificación Ana Sofía Torres.pdf", "identificacion"], ["Comprobante de ingresos.pdf", "comprobante"]] },
  ];
  for (const spec of expedienteSpecs) {
    let expediente = expedienteByTitle.get(spec.title);
    if (!expediente) {
      const result = await api("/api/expedientes", {
        method: "POST",
        headers: { "Idempotency-Key": `seed-${spec.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` },
        body: { scope: spec.scope, title: spec.title, propertyId: spec.propertyId ?? null, contractId: spec.contractId ?? null, contactId: spec.contactId ?? null, advisorUserId: spec.advisorUserId },
      });
      if (result.status !== 201 && result.status !== 200) {
        warn(`No se pudo crear ${spec.title}`, result.data);
        continue;
      }
      created += 1;
      log(`  + ${spec.title}`);
      expediente = { id: result.data.id, documents: [] };
    } else {
      skipped += 1;
      log(`  = ${spec.title}`);
    }
    for (const [name, category] of spec.docs) {
      if (expediente.documents.some((document) => document.name === name)) continue;
      const form = new FormData();
      form.append("file", new File([minimalPdf(`${spec.title} · ${name}`)], name, { type: "application/pdf" }));
      form.append("name", name);
      form.append("category", category);
      const uploaded = await api(`/api/expedientes/${expediente.id}/documentos`, {
        method: "POST",
        form,
        headers: { "Idempotency-Key": `seed-doc-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` },
      });
      if (uploaded.status !== 201 && uploaded.status !== 200) warn(`No se pudo subir ${name}`, uploaded.data);
      else {
        created += 1;
        if (category === "contrato" || name.startsWith("Escritura")) {
          const approved = await api(`/api/expedientes/documentos/${uploaded.data.documentId}/estado`, {
            method: "PATCH",
            headers: { "Idempotency-Key": `seed-aprueba-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` },
            body: { status: "aprobado", notes: "Documento validado en la carga demo" },
          });
          if (approved.status !== 200) warn(`No se pudo aprobar ${name}`, approved.data);
        }
      }
    }
  }

  const summary = requireOk(await api("/api/dashboard?period=30d"), "dashboard");
  const pipeline = requireOk(await api("/api/pipeline/stats"), "estadísticas del pipeline");
  log("");
  log("Resumen");
  log(`  Propiedades: ${(await api("/api/propiedades?limit=200")).data?.properties?.length ?? 0}`);
  log(`  Prospectos en tablero: ${(await api("/api/pipeline/board")).data?.leads?.length ?? 0}`);
  log(`  Visitas: ${(await api("/api/visitas")).data?.visitas?.length ?? (await api("/api/visitas")).data?.length ?? 0}`);
  log(`  Contratos de renta: ${(await api("/api/rentas/contratos")).data?.contracts?.length ?? 0}`);
  log(`  Expedientes: ${(await api("/api/expedientes")).data?.expedientes?.length ?? 0}`);
  log(`  Creados en esta corrida: ${created}`);
  log(`  Ya existentes: ${skipped}`);
  log(`  Dashboard: ${JSON.stringify(summary).slice(0, 200)}`);
  log(`  Pipeline: ${JSON.stringify(pipeline).slice(0, 200)}`);
  if (warnings.length) {
    log("");
    log(`Avisos (${warnings.length})`);
    for (const warning of warnings) log(`  - ${warning}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
