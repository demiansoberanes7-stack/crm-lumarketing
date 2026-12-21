import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const read = (path: string) => readFileSync(resolve(root, path), "utf8");

describe("Ajustes de operación", () => {
  it("renombra el dato de proveedor sin cambiar el campo que se guarda", () => {
    const source = read("src/components/suppliers/suppliers-client.tsx");
    expect(source).toContain("Servicio o producto");
    expect(source).toContain("contactName: form.contactName || null");
  });

  it("limita la captura manual de dirección a los cinco campos solicitados", () => {
    const source = read("src/components/catalog/location-picker.tsx");
    for (const field of ["Estado", "Ciudad", "Colonia / fraccionamiento", "Calle", "Código postal"]) {
      expect(source).toContain(field);
    }
    for (const id of ["ub-pais", "ub-municipio", "ub-exterior", "ub-interior", "ub-lat", "ub-lon"]) {
      expect(source).not.toContain(`id="${id}"`);
    }
  });

  it("muestra el recorrido y acciones del bot sin presentar el panel de evaluación", () => {
    const source = read("src/components/lab/lab-client.tsx");
    expect(source).toContain("Chat de prueba");
    expect(source).toContain("Recorrido del bot");
    expect(source).toContain("Mover en el pipeline");
    expect(source).toContain("Enviar mensaje");
    expect(source).not.toContain("Correr evaluación");
    expect(source).not.toContain("Historial de corridas");
  });

  it("separa ingresos, egresos y neto de la cifra de pipeline en el panel inicial", () => {
    const dashboard = read("src/components/dashboard/dashboard-client.tsx");
    const overview = read("src/components/dashboard/ops-overview.tsx");
    expect(dashboard).toContain("grossExpenses: data.expenses.total");
    expect(dashboard).toContain("netIncome: data.profitability.netIncome");
    expect(overview).toContain("Egresos ${dashboardCurrencyValue(kpis.grossExpenses, currency, usdMxnRate)} · Neto ${dashboardCurrencyValue(kpis.netIncome, currency, usdMxnRate)}");
    expect(overview).not.toContain("money(kpis.");
  });

  it("expone código y correlación cuando la API de agenda falla", () => {
    const source = read("src/components/bookings/bookings-client.tsx");
    expect(source).toContain('response.headers.get("x-correlation-id")');
    expect(source).toContain("${endpoint} respondió ${response.status}");
    expect(source).toContain("Configuración → Diagnósticos");
  });

  it("expone detalles de respuesta para las tres listas reportadas", () => {
    const inbox = read("src/components/inbox/inbox-client.tsx");
    const catalog = read("src/components/catalog/catalog-client.tsx");
    const pipeline = read("src/components/pipeline/pipeline-client.tsx");
    for (const client of [inbox, catalog, pipeline]) expect(client).toContain("clientApiFailure");
    expect(inbox).toContain("listFailureDetail");
    expect(catalog).toContain("listFailureDetail");
    expect(pipeline).toContain("loadFailureDetail");
  });

  it("usa un solo desplegable para ocultar todas las tarjetas de resumen y ajusta Pipeline a móvil", () => {
    const pipeline = read("src/components/pipeline/pipeline-client.tsx");
    const catalog = read("src/components/catalog/catalog-client.tsx");
    const balance = read("src/components/finance/balance-client.tsx");
    expect(pipeline).toContain('title="Resumen del pipeline"');
    expect(catalog).toContain('title="Resumen del inventario de propiedades"');
    expect(balance).toContain('title="Resumen financiero"');
    expect(pipeline).toContain('role="tablist" aria-label="Etapas del pipeline"');
    expect(pipeline).toContain('setMobileStageId(stage.id)');
    expect(pipeline).not.toContain("z-[70]");
  });

  it("ejecuta las migraciones en el start Node y mantiene la ubicación del journal en el código", () => {
    const packageJson = JSON.parse(read("package.json")) as { scripts?: { start?: string } };
    const migration = read("scripts/migrate.mjs");
    const nextConfig = read("next.config.ts");
    const instrumentation = read("src/instrumentation.ts");
    expect(packageJson.scripts?.start).toContain("node scripts/migrate.mjs && next start");
    expect(migration).toContain('path.resolve(process.cwd(), "drizzle")');
    expect(migration).toContain("No se encontró drizzle/meta/_journal.json");
    expect(nextConfig).toContain('"./drizzle/**/*"');
    expect(instrumentation).toContain("await applyDatabaseMigrations()");
  });

  it("reemplaza el gráfico de rendimiento por citas con fecha, estado y datos relevantes", () => {
    const overview = read("src/components/dashboard/ops-overview.tsx");
    const ops = read("src/server/dashboard/ops.ts");
    expect(overview).toContain('title="Historial de citas"');
    expect(overview).not.toContain('title="Rendimiento del agente"');
    expect(overview).toContain("appointment.scheduledAt");
    expect(overview).toContain("appointment.contactName");
    expect(overview).toContain("appointment.assigneeName");
    expect(ops).toContain("appointments: appointmentHistory.map");
    expect(ops).toContain("eq(schema.booking.isTest, false)");
  });

  it("ajusta y envuelve texto de tablas PDF dentro del ancho imprimible", () => {
    const pdf = read("src/server/finances/balance-pdf.ts");
    const layout = read("src/server/finances/balance-pdf-layout.ts");
    expect(pdf).toContain("fitColumnWidths(colWidths, CONTENT_W)");
    expect(pdf).toContain("wrapText(clean(value)");
    expect(layout).toContain("availableWidth / total");
  });

  it("mantiene el encabezado del expediente debajo de sus dos columnas", () => {
    const projectPdf = read("src/server/projects/pdf.ts");
    const balancePdf = read("src/server/finances/balance-pdf.ts");
    expect(projectPdf).toContain("pdfHeaderRuleY(leftContentBottom, headerTop - 31, 10)");
    expect(projectPdf).toContain("y = ruleY - 24");
    expect(projectPdf).toContain("Math.min(260 / img.width, 56 / img.height)");
    expect(projectPdf).not.toContain("page.drawText(fit(14)");
    expect(balancePdf).toContain("pdfHeaderRuleY(leftContentBottom, headerTop - date.size - 3, 12)");
    expect(balancePdf).toContain("const company = fitText(bold, clean(companyName)");
  });

  it("da más tamaño al logo de cotizaciones y mantiene separación del margen derecho", () => {
    const quotePdf = read("src/server/quotes/pdf.ts");
    expect(quotePdf).toContain("const infoRight = PAGE_W - MARGIN - 8");
    expect(quotePdf).toContain("Math.min(200 / img.width, 56 / img.height)");
    expect(quotePdf).not.toContain("drawCompany(y - h - 8, 14)");
  });

  it("reutiliza contactos sintéticos sin depender del nombre de un índice específico", () => {
    const source = read("src/server/lab/runner.ts");
    expect(source).toContain("eq(schema.contact.channel, \"whatsapp\")");
    expect(source).toContain(".onConflictDoNothing();");
    expect(source).not.toContain(".onConflictDoNothing({");
  });

  it("limita el borrado financiero a owner/admin y lo muestra solo en Balance para ellos", () => {
    const charges = read("src/app/api/charges/route.ts");
    const expenses = read("src/app/api/expenses/route.ts");
    const client = read("src/components/finance/balance-client.tsx");
    for (const route of [charges, expenses]) {
      expect(route).toContain("canManageTeam(session.role)");
      expect(route).toContain("export const DELETE = withPermission");
    }
    expect(client).toContain("data?.canManageRecords && <Button");
    expect(client).toContain('deleteLedgerRecord("payment"');
    expect(client).toContain('deleteLedgerRecord("expense"');
  });

  it("mantiene el balance de deuda y el calendario de pagos al eliminar el egreso vinculado", () => {
    const service = read("src/server/finances/service.ts");
    const debts = read("src/server/finances/debts.ts");
    expect(service).toContain("tx.delete(schema.companyDebtPayment)");
    expect(service).toContain("remainingAmount,");
    expect(service).toContain("nextPaymentDate: debt.status === \"cancelada\" ? debt.nextPaymentDate : nextDate");
    expect(debts).toContain("nextPaymentDateBefore: debt.nextPaymentDate");
  });

  it("acorta la navegación de Consentimientos y limita su lectura al tenant", () => {
    const navigation = read("src/components/settings/settings-nav.tsx");
    const route = read("src/app/api/settings/consents/route.ts");
    const schemaGuard = read("src/server/consents/schema.ts");
    expect(navigation).toContain('label: "Consentimientos"');
    expect(navigation).toContain("sm:whitespace-normal");
    expect(route).toContain(".where(scoped(schema.contact.organizationId, session.organizationId))");
    expect(route).toContain("await ensureConsentSchema()");
    expect(schemaGuard).toContain("CREATE TABLE IF NOT EXISTS contact_consent_event");
  });

  it("ofrece avatares vectoriales, incluido el oso, y conserva el lobo guardado", () => {
    const nav = read("src/components/app-nav.tsx");
    const route = read("src/app/api/settings/avatar/route.ts");
    expect(nav).toContain('{ id: "bear", Icon: BearIcon, label: "Osito" }');
    expect(nav).toContain('value === "wolf" ? "bear" : value');
    expect(nav).toContain("<AvatarIcon className=");
    expect(nav).not.toContain("emoji:");
    expect(route).toContain('"bear"');
    expect(route).toContain('"wolf"');
  });

  it("mantiene las tres opciones comerciales de inmuebles y fotos horizontales", () => {
    const catalog = read("src/components/catalog/catalog-client.tsx");
    const inspector = read("src/components/catalog/inventory-inspector.tsx");
    expect(catalog).toContain('aspect-[16/9]');
    expect(catalog).toContain('<option value="disponible">Venta</option>');
    expect(catalog).toContain('<option value="reservado">Apartado</option>');
    expect(catalog).toContain('<option value="vendido">Vendido</option>');
    expect(catalog).not.toContain('<option value="rentado">Rentado</option>');
    expect(inspector).toContain('aspect-[16/9]');
    expect(read("src/components/inspector-panel.tsx")).toContain('max-w-[480px]');
  });

  it("muestra el propietario en lugar del código dentro de Información de una propiedad", () => {
    const inspector = read("src/components/catalog/inventory-inspector.tsx");
    expect(inspector).toContain('const owner = value(product, ["propietario", "dueño", "dueno", "owner"]);');
    expect(inspector).toContain('<Detail label="Propietario" value={owner} />');
    expect(inspector).toContain('<Detail label="Código" value={code(product)} />');
    expect(inspector).toContain('"propietario", "dueño", "dueno", "owner"');
  });

  it("muestra los ingresos en MXN sin controles de moneda en el dashboard", () => {
    const overview = read("src/components/dashboard/ops-overview.tsx");
    const dashboard = read("src/components/dashboard/dashboard-client.tsx");
    expect(dashboard).toContain('const currency: DashboardCurrency = "MXN";');
    expect(dashboard).not.toContain('id="dashboard-currency"');
    expect(overview).not.toContain('id="overview-income-currency"');
    expect(overview).not.toContain("Wallet,");
    expect(overview).toContain("dashboardCurrencyValue(kpis.grossIncome, currency, usdMxnRate)");
    expect(overview).toContain("dashboardCurrencyValue(kpis.grossExpenses, currency, usdMxnRate)");
    expect(overview).toContain('kpis.incomeCount === 1 ? "ingreso registrado" : "ingresos registrados"');
    expect(dashboard).toContain('incomeCount: data.payments.count');
  });

  it("mantiene las acciones de descarga visibles mientras el contenido del volante se desplaza", () => {
    const flyer = read("src/components/catalog/flyer-dialog.tsx");
    expect(flyer).toContain('className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4"');
    expect(flyer).toContain("form-dialog-footer");
    expect(flyer).not.toContain("max-h-[55vh]");
    expect(flyer).toContain("La descarga siempre trae 4 volantes.");
  });

  it("permite recorrer todas las fotos desde el visor de la propiedad", () => {
    const inspector = read("src/components/catalog/inventory-inspector.tsx");
    expect(inspector).toContain('aria-label="Foto anterior"');
    expect(inspector).toContain('aria-label="Foto siguiente"');
    expect(inspector).toContain("(current + direction + images.length) % images.length");
    expect(inspector).toContain("Foto {activeImage + 1} de {images.length}");
  });

  it("mantiene el flyer blanco y coloca precio antes de specs, descripción y contacto", () => {
    const flyer = read("src/app/api/catalog/flyer/route.ts");
    expect(flyer).not.toContain("design.backgroundColor");
    expect(flyer.indexOf("const priceText =")).toBeLessThan(flyer.indexOf("await drawSpecCard"));
    expect(flyer.indexOf("await drawSpecCard")).toBeLessThan(flyer.indexOf("const description ="));
    expect(flyer.indexOf("const description =")).toBeLessThan(flyer.indexOf('page.drawText("ASESOR"'));
    expect(flyer).toContain('preserveAspectRatio="xMidYMid slice"');
    expect(flyer).toContain("flyerContactIconSvg");
    expect(flyer).toContain("roundedRect(page, badgeX");
    expect(flyer).toContain("roundedRect(page, priceX");
    expect(flyer).toContain("roundedRect(page, MARGIN, y, CONTENT_W, height, 15");
    expect(flyer).toContain("y: y + height");
    expect(flyer).toContain("const items = fillFlyerSheet(selectedItems)");
  });

  it("incluye los artículos en las cotizaciones para evitar un fallo al filtrar", () => {
    const service = read("src/server/quotes/service.ts");
    const client = read("src/components/quotes/quotes-client.tsx");
    expect(service).toContain('itemsByQuote.get(row.id) ?? []');
    expect(client).toContain('Array.isArray(quote.items) ? quote.items : []');
    expect(client).toContain('Array.isArray(data?.quotes)');
  });
});
