/** Regresión de proyectos/tareas contra la app real y una BD aislada.
 * DATABASE_URL debe apuntar a zorro_test. E2E_BROWSER=1 incluye flujo visual.
 */
import { aceptarConfirmaciones } from "./lib/confirmaciones.mjs";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import postgres from "postgres";

const base = process.env.APP_BASE_URL ?? "http://localhost:3000";
if (!process.env.DATABASE_URL || new URL(process.env.DATABASE_URL).pathname !== "/zorro_test") throw new Error("Esta prueba requiere la base aislada zorro_test");
const hostBase = new URL(base).hostname;
if (!["localhost", "127.0.0.1", "::1"].includes(hostBase) && process.env.E2E_ALLOW_REMOTE !== "1")
  throw new Error(`La prueba solo corre contra local (recibido: ${base}); define E2E_ALLOW_REMOTE=1 si realmente quieres remoto`);
const sql = postgres(process.env.DATABASE_URL, { max: 2 });
const suffix = Date.now().toString(36);
const otherOrg = `test_tasks_org_${suffix}`;
const teamUser = `test_tasks_user_${suffix}`;
const foreignUser = `test_tasks_foreign_${suffix}`;
const teamMember = `test_tasks_member_${suffix}`;
const foreignStage = `test_tasks_stage_${suffix}`;
let cookie = "";
let projectId, secondProjectId, foreignProjectId, customerId, browser;
let checks = 0;
/** pdf-lib guarda el texto en streams Flate + strings hex: inflar y comparar en hex. */
function pdfAplanado(buf) {
  const plano = buf.toString("latin1");
  const partes = [plano];
  for (const m of plano.matchAll(/stream\r?\n/g)) {
    const inicio = m.index + m[0].length;
    const fin = buf.indexOf(Buffer.from("endstream"), inicio);
    if (fin < 0) continue;
    const chunk = buf.subarray(inicio, fin);
    for (const inflate of [zlib.inflateSync, zlib.inflateRawSync]) {
      try {
        partes.push(inflate(chunk).toString("latin1"));
        break;
      } catch { /* stream sin comprimir o con otro método */ }
    }
  }
  return partes.join("\n");
}
function pdfIncluye(buf, texto) {
  const objetivo = Buffer.from(texto, "latin1").toString("hex").toUpperCase();
  const a = pdfAplanado(buf);
  return a.includes(objetivo) || a.includes(texto);
}
function check(name, condition) { assert.ok(condition, name); checks++; console.log(`OK ${name}`); }
async function api(path, method = "GET", body, authenticated = true) {
  const response = await fetch(`${base}${path}`, { method, headers: { "content-type": "application/json", origin: base, ...(authenticated && cookie ? { cookie } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  const cookies = response.headers.getSetCookie();
  if (cookies.length && authenticated) cookie = cookies.map((c) => c.split(";")[0]).join("; ");
  return { status: response.status, data: await response.json() };
}
try {
  let auth = await api("/api/auth/sign-in/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123" });
  if (auth.status !== 200) auth = await api("/api/auth/sign-up/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123", name: "Operador E2E" });
  check("login", auth.status === 200);
  let [membership] = await sql`SELECT organization_id FROM member WHERE user_id = ${auth.data.user.id} LIMIT 1`;
  if (!membership) {
    // La base E2E conserva sus tenants entre corridas y el registro público se
    // cierra después de la primera organización. Vincula la cuenta de pruebas
    // al tenant aislado existente para hacer reproducible la sesión.
    const [fixtureOrg] = await sql`SELECT id FROM organization ORDER BY created_at, id LIMIT 1`;
    if (!fixtureOrg) throw new Error("zorro_test necesita al menos una organización de fixture");
    await sql`INSERT INTO member (id, organization_id, user_id, role, created_at)
      VALUES (${`e2e_member_${suffix}`}, ${fixtureOrg.id}, ${auth.data.user.id}, 'owner', now())
      ON CONFLICT DO NOTHING`;
    [membership] = await sql`SELECT organization_id FROM member WHERE user_id = ${auth.data.user.id} LIMIT 1`;
    auth = await api("/api/auth/sign-in/email", "POST", { email: "e2e@zorro.test", password: "password-e2e-123" });
    check("renovar sesión después de asignar organización", auth.status === 200);
  }
  check("usuario E2E tiene organización de fixture", !!membership);
  const orgId = membership.organization_id;
  // Simula una instancia que conserva esquema anterior pese a ejecutar la nueva
  // aplicación; los readers críticos deben reparar esas columnas aditivas.
  await sql`ALTER TABLE contact DROP COLUMN IF EXISTS customer_status`;
  await sql`ALTER TABLE contact DROP COLUMN IF EXISTS customer_since`;
  await sql`ALTER TABLE lead DROP COLUMN IF EXISTS is_primary`;
  await sql`ALTER TABLE lead DROP COLUMN IF EXISTS archived_at`;
  await sql`ALTER TABLE project_task DROP COLUMN IF EXISTS archived_at`;
  check("fixture simula columnas de lectura/migración ausentes", true);
  const customerPhone = `52155${String(Date.now()).slice(-10)}`;
  const customerCreated = await api("/api/contacts", "POST", {
    name: `Cliente E2E ${suffix}`, phone: customerPhone, isCustomer: true,
  });
  if (customerCreated.status !== 201) console.error("falló creación cliente E2E", customerCreated.status, customerCreated.data);
  check("crear cliente para estados/prioridad", customerCreated.status === 201);
  customerId = customerCreated.data.contact.id;
  const priorityPatch = await api(`/api/contacts/${customerId}`, "PATCH", {
    priority: "alta", customerStatus: "pausado",
  });
  check("editar prioridad y pausar cliente", priorityPatch.status === 200 && priorityPatch.data.contact.customerStatus === "pausado");
  const customerRows = (await api("/api/contacts?estado=pausado")).data.contacts;
  check("filtrar cliente pausado conserva prioridad", customerRows.some((contact) => contact.id === customerId && contact.priority === "alta"));
  for (const customerStatus of ["cerrado", "perdido", "activo"]) {
    const changed = await api(`/api/contacts/${customerId}`, "PATCH", { customerStatus });
    const filtered = await api(`/api/contacts?estado=${customerStatus}`);
    check(`guardar y filtrar estado ${customerStatus}`, changed.status === 200 && filtered.data.contacts.some((contact) => contact.id === customerId));
  }
  const contactsList = await api("/api/contacts");
  check("la cartera carga contactos", contactsList.status === 200 && Array.isArray(contactsList.data.contacts));
  const pipelineBoard = await api("/api/pipeline/board?pipeline=prospectos");
  check("el tablero del pipeline carga sus etapas y leads", pipelineBoard.status === 200 && Array.isArray(pipelineBoard.data.stages) && Array.isArray(pipelineBoard.data.leads));
  const inbox = await api("/api/conversations");
  check("la bandeja carga conversaciones", inbox.status === 200 && Array.isArray(inbox.data.conversations));
  const linkedProperty = await api("/api/catalog", "POST", {
    name: `Propiedad vinculada ${suffix}`, tipo: "inmueble", price: 25_000_000,
  });
  check("crear propiedad para vínculo de expediente", linkedProperty.status === 201);
  const linkedOffer = await api("/api/ofertas", "POST", {
    contactId: customerId, propertyId: linkedProperty.data.product.id,
  });
  check("vincular cliente y propiedad mediante oferta", linkedOffer.status === 201);
  const catalogWithLinkedContact = await api("/api/catalog");
  const linkedCatalogProperty = catalogWithLinkedContact.data.products.find((product) => product.id === linkedProperty.data.product.id);
  check("catálogo expone el cliente vinculado a la propiedad", linkedCatalogProperty?.linkedContactId === customerId);
  const unlinkedProperty = await api("/api/catalog", "POST", {
    name: `Propiedad sin cliente ${suffix}`, tipo: "inmueble", price: 10_000_000,
  });
  const catalogWithoutOffer = await api("/api/catalog");
  check("propiedad sin oferta no inventa cliente vinculado", catalogWithoutOffer.data.products.find((product) => product.id === unlinkedProperty.data.product.id)?.linkedContactId == null);
  const moduleProduct = await api("/api/catalog", "POST", { name: `Producto Insumos ${suffix}`, price: 100 });
  check("crear producto para historial de elaboraciones", moduleProduct.status === 201);
  const moduleMaterial = await api("/api/modulo-insumos", "POST", {
    name: `Material E2E ${suffix}`, unit: "kg", unitPriceCents: 100,
    minimumQuantity: 1, openingQuantity: 100,
  });
  check("crear insumo con existencia inicial", moduleMaterial.status === 201);
  const materialId = moduleMaterial.data.insumo.id;
  const adjustedMaterial = await api(`/api/modulo-insumos/insumos/${materialId}`, "PATCH", { targetQuantity: 120 });
  check("editar cantidad de inventario registra ajuste", adjustedMaterial.status === 200 && adjustedMaterial.data.insumo.currentQuantity === 120);
  const instructionId = `e2e_instruction_${suffix}`;
  const instructionVersionId = `e2e_instruction_version_${suffix}`;
  await sql`INSERT INTO modulo_insumos_instructive (id, organization_id, product_id, name, active)
    VALUES (${instructionId}, ${orgId}, ${moduleProduct.data.product.id}, ${`Instructivo ${suffix}`}, true)`;
  await sql`INSERT INTO modulo_insumos_instruction_version (id, organization_id, instruction_id, version, instructions_text, lines)
    VALUES (${instructionVersionId}, ${orgId}, ${instructionId}, 1, '', ${JSON.stringify([{
      id: `e2e_line_${suffix}`, materialId, sourceCostLineId: null,
      name: `Material E2E ${suffix}`, quantity: "1", unit: "kg", unitPriceCents: 100, wastePercent: "0",
    }])}::jsonb)`;
  const production = await api("/api/modulo-insumos/elaboraciones", "POST", {
    instructionId, pieces: 2, idempotencyKey: `e2e_production_${suffix}`,
  });
  check("registrar elaboración con descuento de inventario", production.status === 201);
  const productionDate = new Date().toISOString().slice(0, 10);
  const productionHistory = await api(`/api/modulo-insumos/elaboraciones?from=${productionDate}&to=${productionDate}&productId=${moduleProduct.data.product.id}`);
  if (!productionHistory.data.elaboraciones?.some((row) => row.id === production.data.productionId)) console.error("historial producción E2E", productionHistory.status, productionHistory.data, { productionId: production.data.productionId, productId: moduleProduct.data.product.id, productionDate });
  check("filtrar historial por fecha y producto", productionHistory.status === 200 && productionHistory.data.elaboraciones.some((row) => row.id === production.data.productionId));
  const archivedProduction = await api(`/api/modulo-insumos/elaboraciones/${production.data.productionId}`, "PATCH", { archived: true });
  check("archivar elaboración conserva registro", archivedProduction.status === 200);
  const activeHistory = await api("/api/modulo-insumos/elaboraciones");
  check("registro archivado se oculta del historial activo", !activeHistory.data.elaboraciones.some((row) => row.id === production.data.productionId));
  const archivedHistory = await api("/api/modulo-insumos/elaboraciones?archived=true");
  check("registros archivados se pueden consultar", archivedHistory.status === 200 && archivedHistory.data.elaboraciones.some((row) => row.id === production.data.productionId));
  await api(`/api/modulo-insumos/elaboraciones/${production.data.productionId}`, "PATCH", { archived: false });
  const materialAfterArchive = (await api(`/api/modulo-insumos?q=${encodeURIComponent(`Material E2E ${suffix}`)}`)).data.insumos[0];
  check("archivar y restaurar no revierte el consumo de inventario", materialAfterArchive?.currentQuantity === 118);
  await sql`INSERT INTO organization (id, name, slug, created_at) VALUES (${otherOrg}, 'Organización externa de prueba', ${otherOrg}, now())`;
  await sql`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES
    (${teamUser}, 'Responsable de prueba', ${teamUser + '@zorro.test'}, false, now(), now()),
    (${foreignUser}, 'Usuario externo', ${foreignUser + '@zorro.test'}, false, now(), now())`;
  await sql`INSERT INTO member (id, organization_id, user_id, role, created_at) VALUES
    (${teamMember}, ${orgId}, ${teamUser}, 'member', now()),
    (${foreignUser}, ${otherOrg}, ${foreignUser}, 'member', now())`;
  await sql`INSERT INTO project_stage (id, organization_id, name, position) VALUES (${foreignStage}, ${otherOrg}, 'Etapa externa', 0)`;
  check("API de tareas requiere sesión", (await api("/api/tareas", "GET", undefined, false)).status === 401);
  const members = (await api("/api/members")).data.members;
  check("selector entrega userId de miembros de la organización", members.some((m) => m.userId === teamUser) && !members.some((m) => m.userId === foreignUser));
  const created = await api("/api/projects", "POST", { name: `Proyecto pruebas ${suffix}`, projectType: "marketing", assignedUserId: teamUser });
  check("crear proyecto asignado", created.status === 201);
  projectId = created.data.projectId;
  // This fixture tests the Marketing wizard steps, so select its frozen
  // process explicitly; custom projects intentionally start without a template.
  secondProjectId = (await api("/api/projects", "POST", { name: `Segundo proyecto ${suffix}`, projectType: "marketing" })).data.projectId;
  let project = (await api(`/api/projects/${projectId}`)).data.project;
  const stages = project.stages;
  check("siete etapas propias con ID real", stages.length === 7 && project.stageId === stages[0].id && project.avance === 0);
  check("etapa de otra organización rechazada", (await api(`/api/projects/${projectId}/transition`, "POST", { toStageId: foreignStage })).status === 422);
  check("terminar desde etapa inicial rechazado", (await api(`/api/projects/${projectId}/transition`, "POST", { toStageId: stages[0].id, complete: true })).status === 422);
  const race = await Promise.all([1, 2].map(() => api(`/api/projects/${projectId}/transition`, "POST", { toStageId: stages[1].id, expectedStageId: stages[0].id })));
  check("cambio concurrente protegido", race.filter((r) => r.status === 200).length === 1 && race.filter((r) => r.status === 409).length === 1);
  check("retroceder etapa", (await api(`/api/projects/${projectId}/transition`, "POST", { toStageId: stages[0].id })).status === 200);
  for (let i = 1; i < stages.length; i++) {
    check(`completar etapa ${i}`, (await api(`/api/projects/${projectId}/transition`, "POST", { toStageId: stages[i].id, expectedStageId: stages[i - 1].id })).status === 200);
  }
  project = (await api(`/api/projects/${projectId}`)).data.project;
  check("última etapa aún requiere terminar", project.avance < 100);
  check("terminar proyecto", (await api(`/api/projects/${projectId}/transition`, "POST", { toStageId: stages[6].id, complete: true })).status === 200);
  project = (await api(`/api/projects/${projectId}`)).data.project;
  check("100% y cerrado persistidos", project.avance === 100 && project.estado === "cerrado");
  await api(`/api/projects/${projectId}/transition`, "POST", { toStageId: stages[0].id });
  project = (await api(`/api/projects/${projectId}`)).data.project;
  check("reabrir y retroceder recalcula avance", project.estado === "activo" && project.avance === 0);
  check("editar responsable y riesgo", (await api(`/api/projects/${projectId}`, "PATCH", { name: `Proyecto editado ${suffix}`, assignedUserId: teamUser, riesgo: "alto" })).status === 200);
  check("responsable externo rechazado en proyecto", (await api(`/api/projects/${projectId}`, "PATCH", { assignedUserId: foreignUser })).status === 422);
  const taskBase = `/api/projects/${projectId}/tasks`;
  check("tarea en proyecto externo o inexistente rechazada", (await api("/api/projects/no-existe/tasks", "POST", { title: "No crear" })).status === 404);
  check("asignación usa userId, no member.id", (await api(taskBase, "POST", { title: "Inválida", assigneeId: teamMember })).status === 422);
  check("responsable externo rechazado", (await api(taskBase, "POST", { title: "Inválida", assigneeId: foreignUser })).status === 422);
  const taskCreated = await api(taskBase, "POST", { title: `Tarea prueba ${suffix}`, assigneeId: teamUser });
  check("crear tarea asignada", taskCreated.status === 201);
  const taskId = taskCreated.data.taskId;
  let tasks = (await api(taskBase)).data.tasks;
  check("No empezado por defecto y nombre del miembro", tasks[0].estado === "no_empezado" && tasks[0].assigneeName === "Responsable de prueba");
  check("estado inválido rechazado", (await api(`${taskBase}/${taskId}`, "PATCH", { estado: "completada" })).status === 422);
  check("no editar tarea a través de otro proyecto", (await api(`/api/projects/${secondProjectId}/tasks/${taskId}`, "PATCH", { estado: "terminado" })).status === 404);
  for (const estado of ["pendiente", "terminado", "no_empezado"]) {
    check(`cambiar estado a ${estado}`, (await api(`${taskBase}/${taskId}`, "PATCH", { estado })).status === 200);
    const global = await api(`/api/tareas?projectId=${projectId}&estado=${estado}&assigneeId=${teamUser}`);
    check(`estado ${estado} visible globalmente`, global.data.tasks.length === 1 && global.data.tasks[0].id === taskId);
  }
  check("editar descripción, prioridad y vencimiento", (await api(`${taskBase}/${taskId}`, "PATCH", { description: "Editada", prioridad: "alta", dueDate: "2026-12-20T12:00:00.000Z" })).status === 200);
  check("reasignar y quitar vencimiento", (await api(`${taskBase}/${taskId}`, "PATCH", { assigneeId: auth.data.user.id, dueDate: null })).status === 200);
  const archivedTask = await api(`${taskBase}/${taskId}`, "PATCH", { estado: "terminado", archived: true });
  check("archivar tarea terminada", archivedTask.status === 200 && !!archivedTask.data.task.archivedAt);
  check("tarea archivada se oculta del listado normal", !(await api(`/api/tareas?projectId=${projectId}`)).data.tasks.some((task) => task.id === taskId));
  check("tarea archivada sigue disponible al incluir archivo", (await api(`/api/tareas?projectId=${projectId}&archived=true`)).data.tasks.some((task) => task.id === taskId));
  check("desarchivar tarea persiste", (await api(`${taskBase}/${taskId}`, "PATCH", { archived: false })).status === 200 && (await api(`/api/tareas?projectId=${projectId}`)).data.tasks.some((task) => task.id === taskId));
  tasks = (await api(taskBase)).data.tasks;
  check("cambios persistidos sin perder título", tasks[0].description === "Editada" && tasks[0].dueDate === null && tasks[0].title === `Tarea prueba ${suffix}`);
  const report = (await api(`/api/projects/${projectId}/report`)).data.report;
  check("historial con nombres y finalización", report.stageHistory.some((e) => e.fromStageName === stages[0].name) && report.stageHistory.some((e) => e.source === "completado"));

  // ── Módulo de proyectos: expediente por tipos, borradores y PDF ──
  const wf = secondProjectId;
  const wfTaskTitle = `Tarea PDF ${suffix}`;
  const wfTaskDescription = "Descripción detallada de integración en el expediente.";
  const wfTaskCreated = await api(`/api/projects/${wf}/tasks`, "POST", {
    title: wfTaskTitle,
    description: wfTaskDescription,
    assigneeId: auth.data.user.id,
    prioridad: "alta",
    dueDate: "2026-10-22T18:00:00.000Z",
  });
  const wfTaskId = wfTaskCreated.data.taskId;
  check("tarea de proyecto usa prefijo prjt_", wfTaskCreated.status === 201 && wfTaskId.startsWith("prjt_"));
  check("tarea listada en el proyecto", (await api(`/api/projects/${wf}/tasks`)).data.tasks.some((t) => t.id === wfTaskId));
  check("completar tarea desde su API", (await api(`/api/projects/${wf}/tasks/${wfTaskId}`, "PATCH", { estado: "terminado" })).status === 200);
  let wfProjectTasks = (await api(`/api/projects/${wf}/tasks`)).data.tasks;
  check("estado terminado persiste en el proyecto", wfProjectTasks.find((t) => t.id === wfTaskId)?.estado === "terminado");
  check("reabrir tarea desde su API", (await api(`/api/projects/${wf}/tasks/${wfTaskId}`, "PATCH", { estado: "pendiente" })).status === 200);
  wfProjectTasks = (await api(`/api/projects/${wf}/tasks`)).data.tasks;
  check("estado pendiente persiste en el proyecto", wfProjectTasks.find((t) => t.id === wfTaskId)?.estado === "pendiente");

  foreignProjectId = `test_prj_foreign_${suffix}`;
  await sql`INSERT INTO project (id, organization_id, code, name) VALUES (${foreignProjectId}, ${otherOrg}, ${'PRJ-X-' + suffix}, 'Proyecto ajeno')`;
  let wfSteps = (await api(`/api/projects/${wf}/steps`)).data;
  check("stepper con paso general + 7 pasos de marketing", wfSteps.steps.length === 8 && wfSteps.steps[0].key === "general" && wfSteps.status === "borrador");
  check("pasos de otra organización rechazados", (await api(`/api/projects/${foreignProjectId}/steps`)).status === 404);
  check("guardar paso de otra organización rechazado", (await api(`/api/projects/${foreignProjectId}/steps/general`, "PUT", { data: { name: "No" } })).status === 404);
  check("paso inexistente para el tipo rechazado", (await api(`/api/projects/${wf}/steps/inventario`, "PUT", { data: {} })).status === 422);
  check("datos inválidos rechazados con 422", (await api(`/api/projects/${wf}/steps/objetivos`, "PUT", { data: {}, complete: true })).status === 422);
  check("finalizar sin pasos completos rechazado", (await api(`/api/projects/${wf}/status`, "POST", { status: "completado" })).status === 422);
  const genSave = await api(`/api/projects/${wf}/steps/general`, "PUT", { data: { name: `Proyecto workflow ${suffix}`, startDate: "2026-10-01", endDate: "2026-12-15", notas: "Expediente completo" }, complete: true });
  check("completar paso general", genSave.status === 200 && genSave.data.step.status === "completado");
  const rawIdMarker = `ct_private_pdf_${suffix}`;
  await sql`UPDATE project_step SET data = COALESCE(data, '{}'::jsonb) || ${JSON.stringify({ contactId: rawIdMarker, assignedUserId: auth.data.user.id })}::jsonb WHERE project_id = ${wf} AND step_key = 'general'`;
  const genProject = (await api(`/api/projects/${wf}`)).data.project;
  check("nombre y fechas viven en el proyecto", genProject.name === `Proyecto workflow ${suffix}` && String(genProject.startDate).startsWith("2026-10-01") && String(genProject.endDate).startsWith("2026-12-15"));
  check("borrador avanza a en_proceso", genProject.status === "en_proceso" && genProject.estado === "activo");
  check("avance proporcional a pasos", genProject.avance === 13);
  const stepPayloads = {
    objetivos: { objetivo: "Generar leads calificados", meta: "+30% leads" },
    buyer_person: {
      cobertura: "nacional",
      demografia: "30 a 45 años, CDMX y GDL, NSE B/C, dueños de negocio",
      psicografia: "Crecer sin depender de publicidad pagada; valoran los resultados medibles",
      comportamiento: "Compara 3 agencias antes de decidir; objeción principal: costo",
    },
    presupuesto: { presupuesto: 15000, duracion_dias: 90 },
    canales: { canales: ["instagram", "facebook"] },
    contenido: { pilares: "Educación de producto" },
    metricas: { kpis: "CPL, ROAS" },
    cierre: { entregables: "Reporte final editable" },
  };
  for (const [key, data] of Object.entries(stepPayloads)) {
    const r = await api(`/api/projects/${wf}/steps/${key}`, "PUT", { data, complete: true });
    check(`completar paso ${key}`, r.status === 200 && r.data.step.status === "completado");
  }
  wfSteps = (await api(`/api/projects/${wf}/steps`)).data;
  check("avance 100 con todos los pasos completos", wfSteps.avance === 100 && wfSteps.steps.every((s) => s.status === "completado"));
  const draftSave = await api(`/api/projects/${wf}/steps/cierre`, "PUT", { data: { entregables: "Borrador sin completar" }, complete: false });
  check("guardar borrador no completa el paso", draftSave.status === 200 && draftSave.data.step.status === "en_proceso" && draftSave.data.avance === 88);
  check("reponer paso completado", (await api(`/api/projects/${wf}/steps/cierre`, "PUT", { data: { entregables: "Reporte final editable" }, complete: true })).status === 200);
  check("finalizar proyecto", (await api(`/api/projects/${wf}/status`, "POST", { status: "completado" })).status === 200);
  const wfDone = (await api(`/api/projects/${wf}`)).data.project;
  check("completado: avance 100 y estado legado cerrado", wfDone.status === "completado" && wfDone.avance === 100 && wfDone.estado === "cerrado");
  check("reabrir proyecto", (await api(`/api/projects/${wf}/status`, "POST", { status: "en_proceso" })).status === 200 && (await api(`/api/projects/${wf}`)).data.project.estado === "activo");
  const pdfRes = await fetch(`${base}/api/projects/${wf}/pdf`, { headers: { cookie } });
  check("PDF del expediente servido", pdfRes.status === 200 && String(pdfRes.headers.get("content-type")).includes("application/pdf"));
  const pdfBuffer = Buffer.from(await pdfRes.arrayBuffer());
  check("PDF real con encabezado y código", pdfBuffer.subarray(0, 5).toString("latin1") === "%PDF-" && pdfIncluye(pdfBuffer, "EXPEDIENTE DE PROYECTO") && pdfIncluye(pdfBuffer, wfDone.code));
  check("PDF omite IDs técnicos del paso general", !pdfIncluye(pdfBuffer, rawIdMarker) && !pdfIncluye(pdfBuffer, auth.data.user.id));
  check("PDF conserva el progreso y no imprime el campo Riesgo vacío", pdfIncluye(pdfBuffer, "Progreso") && !pdfIncluye(pdfBuffer, "Riesgo"));
  check("PDF desglosa título y descripción de tarea", pdfIncluye(pdfBuffer, wfTaskTitle) && pdfIncluye(pdfBuffer, wfTaskDescription));
  check("PDF incluye estado, prioridad, entrega y responsable", pdfIncluye(pdfBuffer, "Pendiente") && pdfIncluye(pdfBuffer, "Alta") && pdfIncluye(pdfBuffer, "octubre de 2026") && pdfIncluye(pdfBuffer, "Operador E2E"));
  check("PDF sin sesión rechazado", (await fetch(`${base}/api/projects/${wf}/pdf`)).status === 401);

  // ── PDF: mismos datos de empresa y logo que la cotización ──
  const empresa = `Casa Demo ${suffix}`;
  check(
    "sembrar datos de empresa",
    (await api("/api/settings/business", "PUT", {
      companyName: empresa,
      email: "hola@zorro.qa",
      phone: "55 1234 5678",
      address: "Av. Siempre Viva 742",
    })).status === 200
  );
  const pedirPdf = async (qs = "") =>
    Buffer.from(await (await fetch(`${base}/api/projects/${wf}/pdf${qs}`, { headers: { cookie } })).arrayBuffer());
  const pdfEmpresa = await pedirPdf();
  check("PDF con el nombre de la empresa", pdfIncluye(pdfEmpresa, empresa));
  check(
    "PDF con footer de contacto",
    pdfIncluye(pdfEmpresa, "hola@zorro.qa") && pdfIncluye(pdfEmpresa, "55 1234 5678")
  );

  const descarga = await fetch(`${base}/api/projects/${wf}/pdf?download=1`, { headers: { cookie } });
  const disposition = descarga.headers.get("content-disposition") ?? "";
  await descarga.arrayBuffer();
  check(
    "?download=1 devuelve attachment",
    descarga.ok && disposition.startsWith("attachment") && disposition.includes(".pdf")
  );

  async function subirLogo(nombre, mime, contenido) {
    const form = new FormData();
    form.append("file", new Blob([contenido], { type: mime }), nombre);
    const res = await fetch(`${base}/api/settings/business/logo`, {
      method: "POST",
      headers: { cookie },
      body: form,
    });
    return { status: res.status, body: await res.json() };
  }
  const pngLogo = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAAFklEQVR4nGPgjf5PEmIY1TCqYfhqAADpLGcQ7emRCgAAAABJRU5ErkJggg==",
    "base64"
  );
  const svgLogo =
    '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" rx="8" fill="#0d5bff"/><path d="M16 44 L32 16 L48 44 Z" fill="#ffffff"/></svg>';

  const firstLogoUpload = await subirLogo("logo.png", "image/png", pngLogo);
  check("subir logo PNG", firstLogoUpload.status === 200);
  const firstLogoSettings = (await api("/api/settings/business")).data.settings;
  const newLogoUpload = await subirLogo("logo-reemplazo.png", "image/png", pngLogo);
  const replacedLogoSettings = (await api("/api/settings/business")).data.settings;
  check("reemplazar logo genera URL versionada para evitar caché", newLogoUpload.status === 200 && firstLogoSettings.logoUrl !== replacedLogoSettings.logoUrl);
  const logoAsset = await fetch(`${base}${replacedLogoSettings.logoUrl}`);
  check("la URL del logo reemplazado sirve la nueva imagen", logoAsset.ok && logoAsset.headers.get("content-type") === "image/png");
  check("PDF con logo PNG embebido", pdfAplanado(await pedirPdf()).includes("/Image"));
  check("subir logo SVG", (await subirLogo("logo.svg", "image/svg+xml", svgLogo)).status === 200);
  check("PDF rasteriza el logo SVG a imagen", pdfAplanado(await pedirPdf()).includes("/Image"));
  check("eliminar tarea del proyecto", (await api(`/api/projects/${wf}/tasks/${wfTaskId}`, "DELETE")).status === 200);
  check("tarea eliminada ya no aparece en el proyecto", !(await api(`/api/projects/${wf}/tasks`)).data.tasks.some((t) => t.id === wfTaskId));
  // Volcado opcional para inspección visual (solo si E2E_PDF_DUMP define una ruta).
  if (process.env.E2E_PDF_DUMP) {
    const fsdump = await import("node:fs");
    fsdump.writeFileSync(process.env.E2E_PDF_DUMP, await pedirPdf());
  }

  if (process.env.E2E_BROWSER === "1") {
    console.log("Iniciando comprobación visual con Chromium…");
    const { chromium } = await import("playwright");
    const fsmod = await import("node:fs");
    const exe = process.env.CHROMIUM_PATH ?? (fsmod.existsSync("/usr/bin/chromium") ? "/usr/bin/chromium" : undefined);
    browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"] });
    const context = await browser.newContext();
    await context.addCookies(cookie.split("; ").map((pair) => { const i = pair.indexOf("="); return { name: pair.slice(0, i), value: pair.slice(i + 1), url: base }; }));
    const page = await context.newPage();
    const defaultTimeout = 120000;
    page.setDefaultTimeout(defaultTimeout);
    // confirmación del CRM (cambios sin guardar): se acepta como lo haría un usuario.
    await aceptarConfirmaciones(page);
    console.log("Navegando a Proyectos…");
    await page.goto(`${base}/projects?projectId=${projectId}`, { waitUntil: "domcontentloaded" });
    console.log("Página cargada, esperando contenido del proyecto…");
    const continueBtn = page.getByRole("button", { name: /Continuar expediente|Revisar expediente/ });
    await continueBtn.waitFor({ timeout: defaultTimeout });
    console.log("Expediente visible, abriendo stepper…");
    check("UI muestra los pasos del expediente", await page.getByText("Información general").first().isVisible());
    await continueBtn.click();
    await page.getByRole("dialog").waitFor({ timeout: defaultTimeout });
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await page.getByRole("button", { name: "Guardar borrador" }).getByText("Guardar borrador").waitFor({ timeout: defaultTimeout });
    const uiSteps = (await api(`/api/projects/${projectId}/steps`)).data;
    check("UI guarda borrador del paso general", uiSteps.steps[0].status === "en_proceso" && uiSteps.steps[0].data.name === `Proyecto editado ${suffix}`);
    await page.getByRole("button", { name: "Salir del expediente" }).click();
    await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: defaultTimeout });
    console.log("Creando tarea desde formulario…");
    const form = page.locator("form").filter({ has: page.getByText("Nueva tarea", { exact: true }) });
    await form.getByRole("combobox", { name: "Responsable", exact: true }).waitFor({ timeout: defaultTimeout });
    await form.getByLabel("Título", { exact: true }).fill(`Tarea navegador ${suffix}`);
    await form.getByRole("combobox", { name: "Responsable", exact: true }).selectOption(teamUser);
    await form.getByRole("button", { name: "Agregar tarea" }).click();
    await page.getByRole("heading", { name: `Tarea navegador ${suffix}` }).waitFor();
    console.log("Navegando a Tareas…");
    // La navegación principal no tiene entrada "Tareas": la vista vive en /tareas.
    await page.goto(`${base}/tareas`, { waitUntil: "domcontentloaded" });
    await page.getByRole("combobox", { name: "Filtrar proyecto", exact: true }).waitFor({ timeout: defaultTimeout });
    await page.getByRole("combobox", { name: "Filtrar proyecto", exact: true }).selectOption(projectId);
    console.log("Cambiando estado a terminado…");
    const row = page.getByRole("listitem", { name: `Tarea: Tarea navegador ${suffix}`, exact: true });
    await row.getByRole("combobox", { name: "Estado", exact: true }).selectOption("terminado");
    await page.waitForFunction(async ({ projectId, suffix }) => {
      const data = await (await fetch(`/api/tareas?projectId=${projectId}&estado=terminado`)).json();
      return data.tasks.some((t) => t.title === `Tarea navegador ${suffix}`);
    }, { projectId, suffix }, { timeout: defaultTimeout });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.getByRole("combobox", { name: "Filtrar estado", exact: true }).waitFor({ timeout: defaultTimeout });
    await page.getByRole("combobox", { name: "Filtrar estado", exact: true }).selectOption("terminado");
    await row.waitFor();
    check("UI crea tarea asignada y termina desde vista global", (await row.getByRole("combobox", { name: "Responsable", exact: true }).inputValue()) === teamUser);
    console.log("Navegando de Tareas a Proyecto…");
    const projectLink = row.getByRole("link", { name: `Proyecto editado ${suffix}` });
    const projectHref = await projectLink.getAttribute("href");
    await projectLink.click();
    await page.waitForURL(`**${projectHref}**`, { timeout: defaultTimeout });
    await page.getByRole("heading", { name: `Tarea navegador ${suffix}` }).waitFor({ timeout: defaultTimeout });
    check("navegación Tareas → proyecto", page.url().includes(projectId));

    console.log("Flujo completo: selector de tipo → wizard → finalizar…");
    await page.goto(`${base}/projects`, { waitUntil: "domcontentloaded" });
    const nuevoBtn = page.getByRole("button", { name: "Nuevo Proyecto" });
    await nuevoBtn.waitFor({ timeout: defaultTimeout });
    let pickerAbierto = false;
    for (let intento = 0; intento < 6 && !pickerAbierto; intento++) {
      await nuevoBtn.click();
      try {
        await page.getByRole("dialog", { name: "Nuevo proyecto" }).waitFor({ timeout: 5000 });
        pickerAbierto = true;
      } catch { await page.waitForTimeout(1000); }
    }
    check("el selector de tipo se abre", pickerAbierto);
    if (!pickerAbierto) throw new Error("No se abrió el diálogo de tipo de proyecto");
    const picker = page.getByRole("dialog", { name: "Nuevo proyecto" });
    await picker.getByRole("button", { name: /Marketing/ }).first().click();
    await picker.getByLabel("Nombre del proyecto").fill(`Wizard UI ${suffix}`);
    await picker.getByRole("button", { name: "Crear y continuar" }).click();
    await page.getByRole("heading", { name: "1. Información general" }).waitFor({ timeout: defaultTimeout });
    check("el selector de tipo abre el wizard en el paso 1", await page.getByRole("button", { name: "Guardar y continuar" }).isVisible());
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "2. Objetivos" }).waitFor({ timeout: defaultTimeout });
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByText("Revisa los campos marcados antes de guardar.").waitFor({ timeout: defaultTimeout });
    check("el wizard valida campos obligatorios", true);
    await page.getByLabel(/^Objetivo principal/).fill("Generar leads calificados desde la web");
    await page.getByLabel(/^Meta medible/).fill("+30% de leads en 90 días");
    await page.getByRole("button", { name: "Guardar borrador" }).click();
    await page.getByText("Borrador guardado").waitFor({ timeout: defaultTimeout });
    check("guardar borrador marca el paso", true);
    await page.getByRole("button", { name: "Salir del expediente" }).click();
    await page.waitForSelector('[role="dialog"]', { state: "detached", timeout: defaultTimeout });
    await page.getByRole("button", { name: /Continuar expediente|Revisar expediente/ }).click();
    await page.getByRole("dialog").waitFor({ timeout: defaultTimeout });
    const reanudado = await page.getByLabel(/^Objetivo principal/).inputValue();
    check("al reabrir se recuperan los datos del borrador", reanudado === "Generar leads calificados desde la web");
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "3. Buyer person" }).waitFor({ timeout: defaultTimeout });
    await page.getByLabel(/^Cobertura/).selectOption("nacional");
    await page.getByLabel(/^Perfil demográfico/).fill("30 a 45 años, CDMX, NSE B, dueños de negocio");
    await page.getByLabel(/^Perfil psicográfico/).fill("Quieren crecer sin depender de pauta; valoran lo medible");
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "4. Presupuesto" }).waitFor({ timeout: defaultTimeout });
    await page.getByLabel(/^Presupuesto total/).fill("15000");
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "5. Canales y audiencia" }).waitFor({ timeout: defaultTimeout });
    await page.getByLabel("Instagram").check();
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "6. Plan de contenido" }).waitFor({ timeout: defaultTimeout });
    await page.getByLabel(/^Pilares de contenido/).fill("Educación y casos de éxito");
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "7. Métricas y reportes" }).waitFor({ timeout: defaultTimeout });
    await page.getByLabel(/^KPIs a perseguir/).fill("CPL y ROAS");
    await page.getByRole("button", { name: "Guardar y continuar" }).click();
    await page.getByRole("heading", { name: "8. Entregables y cierre" }).waitFor({ timeout: defaultTimeout });
    await page.getByRole("button", { name: "Guardar y finalizar" }).click();
    await page.getByRole("heading", { name: "Proyecto finalizado" }).waitFor({ timeout: defaultTimeout });
    check(
      "finalizar muestra el resumen con PDF",
      await page.getByRole("button", { name: "Descargar PDF", exact: true }).isVisible()
    );
    await page.getByRole("button", { name: "Ver expediente" }).click();
    await page.getByText("Completado", { exact: true }).first().waitFor({ timeout: defaultTimeout });
    await page.getByText("8 de 8 pasos completados").waitFor({ timeout: defaultTimeout });
    check("el expediente refleja 8 de 8 y estado Completado", true);
    console.log("Verificando controles PDF en la lista y vista previa…");
    await page.goto(`${base}/projects`, { waitUntil: "domcontentloaded" });
    const verPdfBtn = page.getByRole("button", { name: /^Ver PDF de PRJ-/ }).first();
    await verPdfBtn.waitFor({ timeout: defaultTimeout });
    check("la lista enseña controles de PDF", await page.getByRole("button", { name: /^Descargar PDF de PRJ-/ }).first().isVisible());
    let modalAbierto = false;
    for (let intento = 0; intento < 5 && !modalAbierto; intento++) {
      await verPdfBtn.click();
      try {
        await page.getByRole("dialog", { name: /^Vista previa de/ }).waitFor({ timeout: 5000 });
        modalAbierto = true;
      } catch { await page.waitForTimeout(1000); }
    }
    check("ver PDF abre la vista previa en modal", modalAbierto);
    if (modalAbierto) {
      await page.locator('iframe[title^="Vista previa"]').waitFor({ timeout: defaultTimeout });
      check("el modal carga el PDF en el iframe", true);
      await page.getByRole("button", { name: "Cerrar vista previa" }).click();
      await page.getByRole("dialog", { name: /^Vista previa de/ }).waitFor({ state: "detached", timeout: defaultTimeout });
      check("el modal se cierra", true);
    }

    const wizardProject = (await api("/api/projects?limit=1")).data.projects.find((p) => p.name === `Wizard UI ${suffix}`);
    check("proyecto creado por la UI persiste completado", !!wizardProject && wizardProject.status === "completado" && wizardProject.avance === 100 && wizardProject.projectType === "marketing");
    await browser.close(); browser = null;
  }
  check("eliminar tarea", (await api(`${taskBase}/${taskId}`, "DELETE")).status === 200);
  check("tarea eliminada ya no aparece", !(await api(taskBase)).data.tasks.some((t) => t.id === taskId));
  // Las notas aceptan imágenes, así que viajan como formulario.
  const noteForm = new FormData();
  noteForm.set("body", `Nota de limpieza ${suffix}`);
  const noteCreated = await fetch(`${base}/api/contacts/${customerId}/notes`, { method: "POST", headers: { origin: base, cookie }, body: noteForm });
  check("crear nota para prueba de limpieza", noteCreated.status === 201);
  const cleanupTables = [
    "contacts", "contactNotes", "messages", "conversations", "leads", "leadStageEvents",
    "projects", "projectStageEvents", "projectTasks", "quotes", "quoteEvents", "charges",
    "payments", "expenses", "bookings", "offeredSlots", "caltodoTasks", "outboundDeliveries",
    "mediaAssets", "agentTestRuns", "agentTestCases", "emailMessages",
  ];
  const fullHistoryPreview = await api("/api/admin/data-cleanup/preview", "POST", {
    allDates: true, tables: cleanupTables,
  });
  check("vista previa de limpieza acepta todo el historial", fullHistoryPreview.status === 200 && fullHistoryPreview.data.counts.contacts >= 1);
  const cleanupRequest = {
    allDates: true, tables: cleanupTables,
    confirmations: ["DELETE_DATABASE_RECORDS", "ACCEPT_CASCADE_DELETE", "ACCEPT_IRREVERSIBLE_DELETE"],
  };
  // Sin un respaldo con restauración probada, la limpieza se niega y no borra nada.
  await sql`DELETE FROM saas_backup_run`;
  const cleanupWithoutBackup = await api("/api/admin/data-cleanup", "POST", cleanupRequest);
  check("limpieza sin respaldo verificado se bloquea", cleanupWithoutBackup.status === 409 && cleanupWithoutBackup.data.error.code === "verified_backup_required");
  check("limpieza bloqueada conserva los clientes", (await api("/api/contacts")).data.contacts.some((contact) => contact.id === customerId));
  // Respaldo simulado: esta base está aislada y no sale a Google.
  await sql`INSERT INTO saas_backup_config (id, owner_user_id, drive_folder_id, spreadsheet_id, enabled, updated_at)
    VALUES ('default', ${auth.data.user.id}, 'e2e', 'e2e', true, now() AT TIME ZONE 'UTC' - interval '1 hour')
    ON CONFLICT (id) DO UPDATE SET enabled = true, updated_at = excluded.updated_at`;
  await sql`INSERT INTO saas_backup_run (id, kind, status, drive_file_id, verified_at, restore_tested_at)
    VALUES ('e2e_backup', 'manual', 'restore_tested', 'e2e', now() AT TIME ZONE 'UTC', now() AT TIME ZONE 'UTC')`;
  const fullHistoryDelete = await api("/api/admin/data-cleanup", "POST", cleanupRequest);
  check("limpieza elimina todos los clientes sin fecha límite", fullHistoryDelete.status === 200 && fullHistoryDelete.data.deleted >= 1);
  check("los clientes eliminados desaparecen de la cartera", !(await api("/api/contacts")).data.contacts.some((contact) => contact.id === customerId));
  console.log(`Proyectos y tareas: ${checks}/${checks} comprobaciones correctas`);
} finally {
  await browser?.close();
  if (projectId) await sql`DELETE FROM project WHERE id = ${projectId}`;
  if (secondProjectId) await sql`DELETE FROM project WHERE id = ${secondProjectId}`;
  if (foreignProjectId) await sql`DELETE FROM project WHERE id = ${foreignProjectId}`;
  if (customerId) await sql`DELETE FROM contact WHERE id = ${customerId} AND organization_id = (SELECT organization_id FROM member WHERE user_id = (SELECT id FROM "user" WHERE email = 'e2e@zorro.test') LIMIT 1)`;
  await sql`DELETE FROM organization WHERE id = ${otherOrg}`;
  await sql`DELETE FROM "user" WHERE id IN (${teamUser}, ${foreignUser})`;
  await sql.end();
}
