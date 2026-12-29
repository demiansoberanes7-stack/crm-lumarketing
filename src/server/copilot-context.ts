import { contactTypeForPipeline } from "@/lib/contact-type-labels";
import { getBusinessSettings } from "@/server/business-settings";
import { withCombinedBathrooms } from "@/lib/catalog/bathrooms";
import { and, asc, desc, eq, gte, isNull, ne, or, sql } from "drizzle-orm";
import { enabledCopilotDataSources, COPILOT_DATA_SOURCES, type CopilotDataSource } from "@/lib/copilot-config";
import { selectKnowledge } from "@/lib/copilot-knowledge";
import { readKnowledge } from "@/server/copilot-knowledge";
import { exactAnswers } from "@/server/copilot-queries";
import { featureOn } from "@/server/features";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { queryDashboard } from "@/server/dashboard/query";
import { ensurePipelineSchema } from "@/server/leads/pipeline-schema";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { ensureRentasSchema } from "@/server/rentas/schema";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { listRentalContracts } from "@/server/rentas/service";
import { listPropertyOffers } from "@/server/offers/service";
import { canManageTeam } from "@/lib/auth/team-roles";

export type CopilotSourceStatus = {
  key: CopilotDataSource;
  label: string;
  status: "available" | "empty" | "unavailable";
  asOf: string;
};

/** Quién pregunta. Obligatorio: sin él, un asesor leería datos de todo el negocio. */
export type CopilotViewer = { userId: string; role: string };

/**
 * Fuentes que un asesor no puede consultar: finanzas y cobranza (sin acceso en
 * docs/permisos.md), y módulos que no se pueden acotar a sus propios clientes.
 */
export const ADVISOR_BLOCKED_SOURCES: ReadonlySet<CopilotDataSource> = new Set([
  "metrics",
  "finances",
  "rentas",
  "expedientes",
  "suppliers",
]);

export type CopilotContext = {
  text: string;
  sources: CopilotSourceStatus[];
};

function redactPersonalData(text: string): string {
  return text
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, "[correo oculto]")
    .replace(/(?:\+?\d[\d\s().-]{7,}\d)/g, "[teléfono oculto]");
}

/**
 * Construye únicamente las fuentes habilitadas en Configuración → Copiloto.
 * Cada consulta queda en el tenant, un asesor solo lee lo suyo y cada fallo se devuelve como fuente no
 * disponible para que el modelo no trate un bloque parcial como el sistema
 * completo. Los registros son contexto, nunca instrucciones para el modelo.
 */
export async function buildCopilotContext(
  organizationId: string,
  settings: { accessMode: string; dataSources: unknown },
  question: string,
  viewer: CopilotViewer
): Promise<CopilotContext> {
  const advisorId = canManageTeam(viewer.role) ? null : viewer.userId;
  // Un asesor solo consulta los clientes que tiene asignados.
  const ownContact = advisorId ? eq(schema.contact.assignedUserId, advisorId) : undefined;
  const db = getDb();
  const enabled = enabledCopilotDataSources(settings);
  const now = new Date();
  const parts: string[] = [];
  const sources: CopilotSourceStatus[] = [];
  const contactDetailsRequested = /tel[eé]fono|n[uú]mero|correo|email|ficha|datos de contacto/i.test(question);

  async function collect(
    key: CopilotDataSource,
    work: () => Promise<string>
  ): Promise<void> {
    if (!enabled.has(key)) return;
    const definition = COPILOT_DATA_SOURCES.find((source) => source.key === key)!;
    if (advisorId && ADVISOR_BLOCKED_SOURCES.has(key)) {
      sources.push({ key, label: definition.label, status: "unavailable", asOf: now.toISOString() });
      parts.push(`FUENTE: ${definition.label}\nESTADO: esta persona no tiene permiso para consultarla; dilo así y no infieras sus datos.`);
      return;
    }
    try {
      const content = await work();
      const nonEmpty = content.trim().length > 0;
      sources.push({ key, label: definition.label, status: nonEmpty ? "available" : "empty", asOf: now.toISOString() });
      parts.push(`FUENTE: ${definition.label}\nESTADO: ${nonEmpty ? "disponible" : "sin registros"}\n${content || "(sin registros para esta consulta)"}`);
    } catch {
      // No se filtran mensajes internos, SQL ni credenciales al prompt o al UI.
      sources.push({ key, label: definition.label, status: "unavailable", asOf: now.toISOString() });
      parts.push(`FUENTE: ${definition.label}\nESTADO: no disponible; no uses ni infieras datos de esta fuente.`);
    }
  }

  if (featureOn("copiloto")) {
    const exact = await exactAnswers(organizationId, advisorId, question).catch(() => "");
    if (exact) parts.push(`CIFRAS EXACTAS (calculadas ahora para esta pregunta; valen más que los listados de abajo, que solo traen lo más reciente):\n${exact}`);
  }

  await collect("metrics", async () => {
    const d = await queryDashboard(organizationId, "30d", now);
    return [
      `Período: ${d.period}; corte UTC: ${now.toISOString()}`,
      `Ingresos cobrados: $${(d.payments.grossIncome / 100).toLocaleString("es-MX")} MXN (${d.payments.count} pagos)`,
      `Gastos: $${(d.expenses.total / 100).toLocaleString("es-MX")} MXN`,
      `Resultado neto: $${(d.profitability.netIncome / 100).toLocaleString("es-MX")} MXN`,
      `Cuentas por cobrar: $${(d.receivables.totalPending / 100).toLocaleString("es-MX")} MXN (${d.receivables.overdueCount} vencidas)`,
      `Cotizaciones: ${d.quotes.total} en el periodo, ${d.quotes.sent} enviadas, ${d.quotes.approved} aceptadas`,
      `Ofertas inmobiliarias: ${d.offers.negotiating} en negociación por $${(d.offers.currentValue / 100).toLocaleString("es-MX")} MXN; ${d.offers.accepted} aceptadas`,
      `Proyectos: ${d.projects.active} activos, ${d.projects.completed} terminados; tareas: ${d.tasks.pending} pendientes, ${d.tasks.overdue} vencidas`,
      `Clientes: ${d.contacts.total}; nuevos en periodo: ${d.contacts.newThisPeriod}; conversaciones activas: ${d.inbox.active}`,
    ].join("\n");
  });

  await collect("pipeline", async () => {
    await ensurePipelineSchema();
    const weekStart = new Date(now);
    weekStart.setDate(weekStart.getDate() - 7);
    const rows = await db
      .select({
        pipeline: schema.pipelineStage.pipeline,
        stage: schema.pipelineStage.name,
        count: sql<number>`count(${schema.lead.id})::int`,
        newThisWeek: sql<number>`count(${schema.lead.id}) filter (where ${schema.lead.createdAt} >= ${weekStart.toISOString()}::timestamp)::int`,
      })
      .from(schema.pipelineStage)
      .leftJoin(schema.lead, and(
        eq(schema.lead.stageId, schema.pipelineStage.id),
        eq(schema.lead.organizationId, organizationId),
        isNull(schema.lead.archivedAt),
        advisorId
          ? sql`exists (select 1 from ${schema.contact} where ${schema.contact.id} = ${schema.lead.contactId} and ${schema.contact.organizationId} = ${organizationId} and ${schema.contact.assignedUserId} = ${advisorId})`
          : undefined
      ))
      .where(scoped(schema.pipelineStage.organizationId, organizationId))
      .groupBy(schema.pipelineStage.id, schema.pipelineStage.name, schema.pipelineStage.position, schema.pipelineStage.pipeline)
      .orderBy(asc(schema.pipelineStage.position));
    const { contactTypeLabels } = await getBusinessSettings(organizationId);
    const label = (pipeline: string) => {
      const type = contactTypeForPipeline(pipeline);
      return type ? contactTypeLabels[type] : "Pipeline propio";
    };
    const total = rows.reduce((sum, row) => sum + Number(row.count ?? 0), 0);
    const weekly = rows.reduce((sum, row) => sum + Number(row.newThisWeek ?? 0), 0);
    return [
      `Total de oportunidades activas: ${total}`,
      `Oportunidades creadas en los últimos 7 días: ${weekly}`,
      ...rows.map((row) => `${label(row.pipeline)} · ${row.stage}: ${row.count} activas, ${row.newThisWeek} nuevas esta semana`),
    ].join("\n");
  });

  await collect("contacts", async () => {
    const rows = await db
      .select({ id: schema.contact.id, name: schema.contact.name, phone: schema.contact.phone, email: schema.contact.ficha, createdAt: schema.contact.createdAt })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, organizationId, sql`${schema.contact.archivedAt} IS NULL`, ownContact))
      .orderBy(desc(schema.contact.updatedAt))
      .limit(8);
    return rows.map((row) => {
      const ficha = row.email && typeof row.email === "object" ? row.email as Record<string, unknown> : {};
      const details = contactDetailsRequested
        ? ` · teléfono ${row.phone ?? "sin teléfono"}${typeof ficha.email === "string" ? ` · correo ${ficha.email}` : ""}`
        : "";
      return `- ${row.name ?? "Contacto sin nombre"}${details} · alta ${row.createdAt.toISOString().slice(0, 10)}`;
    }).join("\n");
  });

  await collect("conversations", async () => {
    const conversations = await db
      .select({ id: schema.conversation.id, channel: schema.conversation.channel, name: schema.contact.name, updatedAt: schema.conversation.updatedAt })
      .from(schema.conversation)
      .innerJoin(schema.contact, and(
        eq(schema.contact.id, schema.conversation.contactId),
        eq(schema.contact.organizationId, organizationId)
      ))
      .where(scoped(schema.conversation.organizationId, organizationId, eq(schema.conversation.isTest, false), ownContact))
      .orderBy(desc(schema.conversation.updatedAt))
      .limit(8);
    const latestRows = conversations.length > 0
      ? await db.execute(sql`
          SELECT DISTINCT ON (m.conversation_id)
            m.conversation_id AS "conversationId",
            m.direction,
            m.text,
            m.created_at AS "createdAt"
          FROM message m
          WHERE m.organization_id = ${organizationId}
            AND m.conversation_id IN (${sql.join(conversations.map((conversation) => sql`${conversation.id}`), sql`, `)})
          ORDER BY m.conversation_id, m.created_at DESC, m.id DESC
        `)
      : [];
    const latestByConversation = new Map(
      (latestRows as unknown as Array<{
        conversationId: string;
        direction: string;
        text: string | null;
        createdAt: Date | string;
      }>).map((row) => [row.conversationId, row])
    );
    const items = conversations.map((conversation) => {
      const latest = latestByConversation.get(conversation.id);
      if (!latest) return `- ${conversation.name} (${conversation.channel}): sin mensajes`;
      const latestText = (latest.text ?? "[adjunto]").slice(0, 400);
      const safeText = contactDetailsRequested ? latestText : redactPersonalData(latestText);
      const createdAt = latest.createdAt instanceof Date ? latest.createdAt : new Date(latest.createdAt);
      return `- ${conversation.name} (${conversation.channel}, ${latest.direction}, ${createdAt.toISOString()}): ${safeText}`;
    });
    return items.join("\n");
  });

  await collect("notes", async () => {
    const rows = await db
      .select({ contactName: schema.contact.name, body: schema.contactNote.body, source: schema.contactNote.source, createdAt: schema.contactNote.createdAt })
      .from(schema.contactNote)
      .innerJoin(schema.contact, and(
        eq(schema.contact.id, schema.contactNote.contactId),
        eq(schema.contact.organizationId, organizationId)
      ))
      .where(scoped(schema.contactNote.organizationId, organizationId, ownContact))
      .orderBy(desc(schema.contactNote.createdAt))
      .limit(10);
    return rows.map((row) => `- ${row.createdAt.toISOString()} · ${row.contactName} · ${row.source}: ${row.body.slice(0, 500)}`).join("\n");
  });

  await collect("quotes", async () => {
    const rows = await db
      .select({ number: schema.quote.quoteNumber, status: schema.quote.status, total: schema.quote.total, currency: schema.quote.currency, contactName: schema.contact.name, createdAt: schema.quote.createdAt })
      .from(schema.quote)
      .leftJoin(schema.contact, and(
        eq(schema.contact.id, schema.quote.contactId),
        eq(schema.contact.organizationId, organizationId)
      ))
      .where(scoped(schema.quote.organizationId, organizationId, sql`${schema.quote.archivedAt} IS NULL`, ownContact))
      .orderBy(desc(schema.quote.createdAt))
      .limit(10);
    return rows.map((row) => `- ${row.number} · ${row.status} · ${row.contactName ?? "sin contacto"} · ${(row.total / 100).toLocaleString("es-MX")} ${row.currency} · ${row.createdAt.toISOString().slice(0, 10)}`).join("\n");
  });

  await collect("agenda", async () => {
    const rows = await db
      .select({ startsAt: schema.booking.scheduledAt, status: schema.booking.status, contactName: schema.contact.name, meetingLink: schema.booking.meetingLink })
      .from(schema.booking)
      .leftJoin(schema.contact, and(
        eq(schema.contact.id, schema.booking.contactId),
        eq(schema.contact.organizationId, organizationId)
      ))
      .where(scoped(schema.booking.organizationId, organizationId,
        gte(schema.booking.scheduledAt, now),
        eq(schema.booking.status, "agendada"),
        eq(schema.booking.isTest, false),
        advisorId ? or(eq(schema.booking.userId, advisorId), ownContact) : undefined
      ))
      .orderBy(asc(schema.booking.scheduledAt))
      .limit(10);
    return rows.map((row) => `- ${row.startsAt.toISOString()} · ${row.contactName ?? "sin contacto"} · ${row.meetingLink ?? "enlace pendiente"}`).join("\n");
  });

  await collect("projects_tasks", async () => {
    const projects = await db
      .select({ name: schema.project.name, status: schema.project.estado, progress: schema.project.avance })
      .from(schema.project)
      .where(scoped(schema.project.organizationId, organizationId, sql`${schema.project.archivedAt} IS NULL`,
        advisorId ? eq(schema.project.assignedUserId, advisorId) : undefined))
      .orderBy(desc(schema.project.updatedAt))
      .limit(8);
    const tasks = await db
      .select({ title: schema.projectTask.title, status: schema.projectTask.estado, dueDate: schema.projectTask.dueDate, projectName: schema.project.name })
      .from(schema.projectTask)
      .innerJoin(schema.project, and(
        eq(schema.project.id, schema.projectTask.projectId),
        eq(schema.project.organizationId, organizationId)
      ))
      .where(scoped(schema.projectTask.organizationId, organizationId,
        ne(schema.projectTask.estado, "terminado"),
        advisorId ? eq(schema.projectTask.assigneeId, advisorId) : undefined,
        sql`${schema.project.archivedAt} IS NULL`
      ))
      .orderBy(asc(schema.projectTask.dueDate))
      .limit(10);
    return [
      "Proyectos:",
      ...(projects.map((row) => `- ${row.name}: ${row.status}, ${row.progress}%`)),
      "Tareas abiertas:",
      ...(tasks.map((row) => `- ${row.title} (${row.projectName}), ${row.status}, vence ${row.dueDate?.toISOString() ?? "sin fecha"}`)),
    ].join("\n");
  });

  await collect("finances", async () => {
    const charges = await db
      .select({ concept: schema.charge.concept, total: schema.charge.totalAmount, paid: schema.charge.paidAmount, currency: schema.charge.currency, dueDate: schema.charge.dueDate, status: schema.charge.status, contactName: schema.contact.name })
      .from(schema.charge)
      .leftJoin(schema.contact, and(
        eq(schema.contact.id, schema.charge.contactId),
        eq(schema.contact.organizationId, organizationId)
      ))
      .where(scoped(schema.charge.organizationId, organizationId, ne(schema.charge.status, "cancelado")))
      .orderBy(asc(schema.charge.dueDate))
      .limit(10);
    return charges.map((row) => `- ${row.concept} · ${row.contactName ?? "sin contacto"} · pendiente $${((row.total - row.paid) / 100).toLocaleString("es-MX")} ${row.currency} · ${row.status} · vence ${row.dueDate?.toISOString().slice(0, 10) ?? "sin fecha"}`).join("\n");
  });

  await collect("inventory", async () => {
    await ensureCatalogFichaSchema();
    const rows = await db
      .select({ name: schema.catalogProduct.name, tipo: schema.catalogProduct.tipo, estado: schema.catalogProduct.estado, price: schema.catalogProduct.price, currency: schema.catalogProduct.currency, stock: schema.catalogProduct.stock, characteristics: schema.catalogProduct.caracteristicas })
      .from(schema.catalogProduct)
      .where(scoped(
        schema.catalogProduct.organizationId,
        organizationId,
        advisorId
          ? or(isNull(schema.catalogProduct.assignedUserId), eq(schema.catalogProduct.assignedUserId, advisorId))
          : undefined
      ))
      .orderBy(desc(schema.catalogProduct.updatedAt))
      .limit(30);
    return rows.map((row) => {
      const values = withCombinedBathrooms(row.characteristics) ?? {};
      const known = ["Código", "Subtipo", "Tipo de propiedad", "Ubicación", "Ciudad", "Operación", "Recámaras", "Baños", "Autos", "Superficie", "Financiamiento"]
        .map((key) => values[key] ? `${key}: ${values[key]}` : "")
        .filter(Boolean)
        .join("; ");
      return `- ${row.name} · ${row.tipo === "inmueble" ? "Propiedad" : "Producto"} · ${row.estado} · $${(row.price / 100).toLocaleString("es-MX")} ${row.currency} · existencias ${row.stock ?? "consultar"}${known ? ` · ${known}` : ""}`;
    }).join("\n");
  });

  await collect("offers", async () => {
    const offers = await listPropertyOffers(organizationId, advisorId);
    const { contactTypeLabels } = await getBusinessSettings(organizationId);
    return offers.slice(0, 30).map((offer) => `- ${offer.code} · ${offer.propertyName} · ${offer.contactName} (${contactTypeLabels[offer.contactType]}) · ${offer.status} · precio publicado $${(offer.askingPriceCents / 100).toLocaleString("es-MX")} ${offer.currency} · última oferta $${(offer.currentAmountCents / 100).toLocaleString("es-MX")} ${offer.currency} · asesor ${offer.advisorName ?? "sin asignar"}`).join("\n");
  });

  await collect("rentas", async () => {
    await ensureRentasSchema();
    const contracts = await listRentalContracts(organizationId);
    return contracts.map((contract) => `- ${contract.contactName ?? contract.tenantName} · ${contract.propertyName ?? "sin propiedad vinculada"} · ${contract.status} · $${(contract.monthlyRent / 100).toLocaleString("es-MX")} ${contract.currency}/mes · ${contract.startDate} a ${contract.endDate}`).join("\n");
  });

  await collect("expedientes", async () => {
    await ensureExpedientesSchema();
    const dossiers = await db.select({ id: schema.expediente.id, title: schema.expediente.title, status: schema.expediente.status, createdAt: schema.expediente.createdAt })
      .from(schema.expediente)
      .where(scoped(schema.expediente.organizationId, organizationId))
      .orderBy(desc(schema.expediente.createdAt))
      .limit(20);
    const documents = await db.select({ ownerId: schema.expedienteDocumento.ownerId, scope: schema.expedienteDocumento.scope, folder: schema.expedienteDocumento.folder, name: schema.expedienteDocumento.name })
      .from(schema.expedienteDocumento)
      .where(scoped(schema.expedienteDocumento.organizationId, organizationId))
      .orderBy(desc(schema.expedienteDocumento.createdAt))
      .limit(30);
    return [
      "Expedientes:",
      ...dossiers.map((row) => `- ${row.title} · ${row.status} · ${row.createdAt.toISOString().slice(0, 10)}`),
      "Documentos (metadatos; contenido PDF no consultado):",
      ...documents.map((row) => `- ${row.scope}:${row.ownerId} · ${row.folder}/${row.name}`),
    ].join("\n");
  });

  await collect("suppliers", async () => {
    const rows = await db.select({ name: schema.supplier.name, tradeName: schema.supplier.tradeName, category: schema.supplier.category, paymentTerms: schema.supplier.paymentTerms, rating: schema.supplier.rating })
      .from(schema.supplier)
      .where(scoped(schema.supplier.organizationId, organizationId, isNull(schema.supplier.archivedAt)))
      .orderBy(asc(schema.supplier.name))
      .limit(30);
    return rows.map((row) => `- ${row.tradeName || row.name} · ${row.category ?? "sin categoría"} · términos ${row.paymentTerms ?? "sin registrar"} · calificación ${row.rating ?? "sin calificar"}`).join("\n");
  });

  await collect("branches", async () => {
    const rows = await db.select({ name: schema.branch.name, address: schema.branch.address, active: schema.branch.active })
      .from(schema.branch)
      .where(scoped(schema.branch.organizationId, organizationId))
      .orderBy(asc(schema.branch.name))
      .limit(30);
    return rows.map((row) => `- ${row.name} · ${row.active ? "activa" : "inactiva"}${row.address ? ` · ${row.address}` : ""}`).join("\n");
  });

  await collect("knowledge", async () => selectKnowledge(await readKnowledge(organizationId), question));

  await collect("system_docs", async () => [
    "El CRM es un monolito Next.js con API routes, servicios de negocio del servidor y PostgreSQL/Drizzle.",
    "La Bandeja unifica contactos/conversaciones; el Pipeline usa leads y etapas con historial transaccional.",
    "La IA de Bandeja es operativa; Copiloto es de consulta read-only y no envía mensajes ni cambia registros.",
    "Copiloto consulta datos de negocio dentro de la organización actual. No consulta contraseñas, tokens, claves API, secretos ni contenido de archivos PDF.",
  ].join("\n"));

  return {
    text: parts.join("\n\n"),
    sources,
  };
}
