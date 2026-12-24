import { advisorId, mine } from "@/server/auth/advisor-scope";
import { and, asc, desc, eq, ilike, isNull, or, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { withAuth } from "@/lib/api";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { normalizeText } from "@/lib/search";
import { likeContains, escapeLike } from "@/lib/db/like";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { ensureRentasSchema } from "@/server/rentas/schema";
import { ensureExpedientesSchema } from "@/server/expedientes/schema";
import { ensurePropertyOffersSchema } from "@/server/offers/schema";
import { ensurePipelineSchema } from "@/server/leads/pipeline-schema";

export const dynamic = "force-dynamic";

type SearchResult = { id: string; kind: string; module: string; title: string; detail: string; href: string };

type SearchColumn = AnyColumn | SQL;

function match(columns: SearchColumn[], query: string) {
  const terms = normalizeText(query).trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!terms.length) return sql`false`;
  // «maria» encuentra a «María»: la consulta y las columnas se comparan sin acentos.
  const plain = columns.map((column) => sql`translate(lower(${column}), 'áàäâãéèëêíìïîóòöôõúùüûñç', 'aaaaaeeeeiiiiooooouuuunc')`);
  return and(...terms.map((term) => {
    const contains = or(...plain.map((column) => ilike(column, likeContains(term))))!;
    if (term.length < 3) return contains;
    const fuzzy = `%${[...term].map(escapeLike).join("%")}%`;
    return or(contains, ...plain.map((column) => ilike(column, fuzzy)))!;
  }))!;
}

function href(base: string, value: string) {
  return `${base}?q=${encodeURIComponent(value)}`;
}

export const GET = withAuth(async (session, req: Request) => {
  const query = new URL(req.url).searchParams.get("q")?.trim().slice(0, 80) ?? "";
  if (query.length < 2) return Response.json({ results: [] as SearchResult[] });
  const db = getDb();
  // Un asesor solo encuentra lo que también puede abrir.
  const own = advisorId(session);
  await Promise.all([
    ensureCatalogFichaSchema(),
    ensureRentasSchema(),
    ensureExpedientesSchema(),
    ensurePropertyOffersSchema(),
    ensurePipelineSchema(),
  ]);

  const [contacts, leads, inventory, projects, tasks, quotes, folders, suppliers, rentals, offers] = await Promise.all([
    db.select({ id: schema.contact.id, name: schema.contact.name, phone: schema.contact.phone, estado: schema.contact.customerSince })
      .from(schema.contact)
      .where(scoped(schema.contact.organizationId, session.organizationId, own ? mine.contact(own) : undefined, isNull(schema.contact.archivedAt), match([schema.contact.name, schema.contact.phone, schema.contact.notes], query)))
      .orderBy(desc(schema.contact.updatedAt)).limit(5),
    db.select({ id: schema.lead.id, name: schema.contact.name, stage: schema.pipelineStage.name, pipeline: schema.pipelineStage.pipeline })
      .from(schema.lead)
      .innerJoin(schema.contact, and(eq(schema.contact.id, schema.lead.contactId), eq(schema.contact.organizationId, session.organizationId)))
      .innerJoin(schema.pipelineStage, and(eq(schema.pipelineStage.id, schema.lead.stageId), eq(schema.pipelineStage.organizationId, session.organizationId)))
      .where(scoped(schema.lead.organizationId, session.organizationId, own ? mine.contact(own) : undefined, isNull(schema.lead.archivedAt), match([schema.contact.name, schema.pipelineStage.name], query)))
      .orderBy(desc(schema.lead.updatedAt)).limit(5),
    db.select({ id: schema.catalogProduct.id, name: schema.catalogProduct.name, tipo: schema.catalogProduct.tipo, estado: schema.catalogProduct.estado, price: schema.catalogProduct.price, currency: schema.catalogProduct.currency, characteristics: schema.catalogProduct.caracteristicas })
      .from(schema.catalogProduct)
      .where(scoped(schema.catalogProduct.organizationId, session.organizationId, own ? mine.visibleProduct(own) : undefined, match([schema.catalogProduct.name, schema.catalogProduct.description, schema.catalogProduct.shortDescription, sql`${schema.catalogProduct.caracteristicas}::text`], query)))
      .orderBy(desc(schema.catalogProduct.updatedAt)).limit(5),
    db.select({ id: schema.project.id, name: schema.project.name, estado: schema.project.estado, service: schema.project.service })
      .from(schema.project)
      .where(scoped(schema.project.organizationId, session.organizationId, own ? mine.project(own) : undefined, isNull(schema.project.archivedAt), match([schema.project.name, schema.project.service, schema.project.notas], query)))
      .orderBy(desc(schema.project.updatedAt)).limit(5),
    db.select({ id: schema.projectTask.id, projectId: schema.projectTask.projectId, title: schema.projectTask.title, estado: schema.projectTask.estado, projectName: schema.project.name })
      .from(schema.projectTask)
      .innerJoin(schema.project, and(eq(schema.project.id, schema.projectTask.projectId), eq(schema.project.organizationId, session.organizationId)))
      .where(scoped(schema.projectTask.organizationId, session.organizationId, own ? mine.task(own) : undefined, match([schema.projectTask.title, schema.projectTask.description, schema.project.name], query)))
      .orderBy(desc(schema.projectTask.updatedAt)).limit(5),
    db.select({ id: schema.quote.id, number: schema.quote.quoteNumber, status: schema.quote.status, contactName: schema.contact.name })
      .from(schema.quote)
      .leftJoin(schema.contact, and(eq(schema.contact.id, schema.quote.contactId), eq(schema.contact.organizationId, session.organizationId)))
      .where(scoped(schema.quote.organizationId, session.organizationId, own ? mine.quote(own) : undefined, match([schema.quote.quoteNumber, schema.contact.name], query)))
      .orderBy(desc(schema.quote.createdAt)).limit(5),
    db.select({ id: schema.expediente.id, title: schema.expediente.title, status: schema.expediente.status })
      .from(schema.expediente)
      .where(scoped(schema.expediente.organizationId, session.organizationId, own ? eq(schema.expediente.assignedUserId, own) : undefined, match([schema.expediente.title, schema.expediente.status], query)))
      .orderBy(desc(schema.expediente.createdAt)).limit(5),
    db.select({ id: schema.supplier.id, name: schema.supplier.name, tradeName: schema.supplier.tradeName, category: schema.supplier.category })
      .from(schema.supplier)
      .where(scoped(schema.supplier.organizationId, session.organizationId, isNull(schema.supplier.archivedAt), match([schema.supplier.name, schema.supplier.tradeName, schema.supplier.category], query)))
      .orderBy(asc(schema.supplier.name)).limit(5),
    db.select({ id: schema.rentalContract.id, tenantName: schema.rentalContract.tenantName, status: schema.rentalContract.status, propertyName: schema.catalogProduct.name })
      .from(schema.rentalContract)
      .leftJoin(schema.catalogProduct, and(eq(schema.catalogProduct.id, schema.rentalContract.inventoryId), eq(schema.catalogProduct.organizationId, session.organizationId)))
      .where(scoped(schema.rentalContract.organizationId, session.organizationId, own ? mine.rental(own) : undefined, match([schema.rentalContract.tenantName, schema.rentalContract.status, schema.catalogProduct.name], query)))
      .orderBy(desc(schema.rentalContract.createdAt)).limit(5),
    db.select({ id: schema.propertyOffer.id, code: schema.propertyOffer.code, status: schema.propertyOffer.status, contactName: schema.contact.name, propertyName: schema.catalogProduct.name })
      .from(schema.propertyOffer)
      .innerJoin(schema.contact, and(eq(schema.contact.id, schema.propertyOffer.contactId), eq(schema.contact.organizationId, session.organizationId)))
      .innerJoin(schema.catalogProduct, and(eq(schema.catalogProduct.id, schema.propertyOffer.propertyId), eq(schema.catalogProduct.organizationId, session.organizationId)))
      .where(scoped(schema.propertyOffer.organizationId, session.organizationId, own ? mine.offer(own) : undefined, match([schema.propertyOffer.code, schema.contact.name, schema.catalogProduct.name, schema.propertyOffer.status], query)))
      .orderBy(desc(schema.propertyOffer.updatedAt)).limit(5),
  ]);

  const results: SearchResult[] = [
    ...contacts.map((row) => ({ id: row.id, kind: row.estado ? "Cliente" : "Prospecto", module: row.estado ? "Clientes" : "Prospectos", title: row.name, detail: row.phone ?? "Sin teléfono", href: `${row.estado ? "/contacts" : "/prospectos"}?contact=${encodeURIComponent(row.id)}` })),
    ...leads.map((row) => ({ id: row.id, kind: row.pipeline === "clientes" ? "Cliente" : "Prospecto", module: "Pipeline", title: row.name, detail: row.stage, href: `/pipeline?pipeline=${row.pipeline}&search=${encodeURIComponent(row.name)}` })),
    ...inventory.map((row) => ({ id: row.id, kind: row.tipo === "inmueble" ? "Propiedad" : "Producto", module: "Catálogo", title: row.name, detail: `${row.estado} · ${(row.price / 100).toLocaleString("es-MX")} ${row.currency}`, href: href("/catalog", row.name) })),
    ...projects.map((row) => ({ id: row.id, kind: "Proyecto", module: "Proyectos", title: row.name, detail: `${row.estado}${row.service ? ` · ${row.service}` : ""}`, href: `/projects?projectId=${encodeURIComponent(row.id)}` })),
    ...tasks.map((row) => ({ id: row.id, kind: "Tarea", module: "Tareas", title: row.title, detail: `${row.projectName} · ${row.estado}`, href: `/tareas?q=${encodeURIComponent(row.title)}` })),
    ...quotes.map((row) => ({ id: row.id, kind: "Cotización", module: "Cotizaciones", title: row.number, detail: `${row.contactName ?? "Sin contacto"} · ${row.status}`, href: `/quotes?q=${encodeURIComponent(row.number)}` })),
    ...folders.map((row) => ({ id: row.id, kind: "Expediente", module: "Expedientes", title: row.title, detail: row.status, href: href("/expedientes", row.title) })),
    ...suppliers.map((row) => ({ id: row.id, kind: "Proveedor", module: "Proveedores", title: row.tradeName || row.name, detail: row.category ?? "Sin categoría", href: `/suppliers?q=${encodeURIComponent(row.tradeName || row.name)}` })),
    ...rentals.map((row) => ({ id: row.id, kind: "Crédito", module: "Finanzas", title: row.tenantName, detail: `${row.propertyName ?? "Sin propiedad"} · ${row.status}`, href: "/balance" })),
    ...offers.map((row) => ({ id: row.id, kind: "Oferta", module: "Ofertas", title: `${row.code} · ${row.propertyName}`, detail: `${row.contactName} · ${row.status}`, href: `/ofertas?q=${encodeURIComponent(row.code)}` })),
  ];
  return Response.json({ results: results.slice(0, 50) });
});
