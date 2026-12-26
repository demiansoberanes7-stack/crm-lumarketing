/**
 * PDF del expediente de proyecto — documento estructurado real
 * (mismo motor pdf-lib que las cotizaciones: sin navegador).
 */
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { and, eq, inArray } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { getBusinessSettings } from "@/server/business-settings";
import { getBranding } from "@/server/branding";
import { pdfInkOn } from "@/lib/branding";
import {
  clean,
  tryLoadLogo,
  drawFooterInfo,
  fitLines,
  fitText,
  linesThatFit,
  wrapParagraphs,
  wrapText,
  money,
  PAGE_W,
  PAGE_H,
  MARGIN,
  CONTENT_W,
  pdfHeaderRuleY,
  textWidth,
} from "@/server/documents/pdf";
import {
  PROJECT_STATUS_LABELS,
  formatFieldValue,
  getProjectType,
  type ProjectStatus,
} from "@/lib/project-types";
import { getProject, listTasks } from "./service";
import { listProjectSteps } from "./steps";
import { listItems } from "./items";

const DARK = rgb(0.13, 0.13, 0.13);
const GRAY = rgb(0.45, 0.45, 0.45);
const LIGHT_GRAY = rgb(0.88, 0.88, 0.88);
const ROW_ALT = rgb(0.96, 0.96, 0.96);

/** Hex de la marca (0-255) → tinta pdf-lib (0-1). */
function hexRgb(hex: string) {
  return rgb(
    parseInt(hex.slice(1, 3), 16) / 255,
    parseInt(hex.slice(3, 5), 16) / 255,
    parseInt(hex.slice(5, 7), 16) / 255
  );
}

export async function projectPdf(
  organizationId: string,
  projectId: string
): Promise<{ bytes: Uint8Array; filename: string } | null> {
  const project = await getProject(organizationId, projectId);
  if (!project) return null;

  const [bs, branding, stepResult, tasks, items] = await Promise.all([
    getBusinessSettings(organizationId),
    getBranding(organizationId),
    listProjectSteps(organizationId, projectId),
    listTasks(organizationId, projectId),
    listItems(organizationId, projectId),
  ]);

  // Colores configurados en Configuración → Marca (default naranja Zorro Tech);
  // el expediente salía con un dorado que no era de la marca.
  const HEADER_BG = hexRgb(branding.pdfColors.header);
  const ACCENT = hexRgb(branding.pdfColors.accent);
  const ink = pdfInkOn(branding.pdfColors.header);
  const HEADER_INK = rgb(ink.r / 255, ink.g / 255, ink.b / 255);

  const db = getDb();
  const [contact] = project.contactId
    ? await db
        .select({ name: schema.contact.name, phone: schema.contact.phone })
        .from(schema.contact)
        .where(
          scoped(
            schema.contact.organizationId,
            organizationId,
            eq(schema.contact.id, project.contactId)
          )
        )
        .limit(1)
    : [];
  const [assignee] = project.assignedUserId
    ? await db
        .select({ name: schema.user.name, email: schema.user.email })
        .from(schema.user)
        .where(eq(schema.user.id, project.assignedUserId))
        .limit(1)
    : [];
  const taskAssigneeIds = [...new Set(tasks.flatMap((task) => task.assigneeId ? [task.assigneeId] : []))];
  const taskAssignees = taskAssigneeIds.length
    ? await db
        .select({ id: schema.user.id, name: schema.user.name, email: schema.user.email })
        .from(schema.user)
        .innerJoin(schema.member, eq(schema.member.userId, schema.user.id))
        .where(and(eq(schema.member.organizationId, organizationId), inArray(schema.user.id, taskAssigneeIds)))
    : [];
  const taskAssigneeById = new Map(taskAssignees.map((user) => [user.id, user]));

  const typeLabel =
    project.projectTypeLabel ?? getProjectType(project.projectType)?.label ?? project.projectType;
  const status = (project.status as ProjectStatus) ?? "borrador";
  const defs = stepResult.steps;
  const completed = stepResult.steps.filter((s) => s.status === "completado").length;

  const doc = await PDFDocument.create();
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  doc.setTitle(`Proyecto ${project.code}`);
  doc.setAuthor(bs.companyName || "Zorro Tech");

  let page = doc.addPage([PAGE_W, PAGE_H]);
  let y = PAGE_H - MARGIN;

  const checkPage = (needed: number) => {
    if (y - needed < MARGIN + 40) {
      page = doc.addPage([PAGE_W, PAGE_H]);
      y = PAGE_H - MARGIN;
    }
  };

  const line = (text: string, font = regular, size = 9, color = GRAY, x = MARGIN) => {
    // Renglón por renglón: un texto más alto que la hoja continúa en la
    // siguiente en vez de imprimirse encima del pie.
    for (const l of wrapParagraphs(text, font, size, PAGE_W - MARGIN - x)) {
      checkPage(size + 4);
      page.drawText(clean(l), { x, y, size, font, color });
      y -= size + 4;
    }
  };

  const label = (text: string) => {
    checkPage(18);
    page.drawText(clean(text), { x: MARGIN, y, size: 9, font: bold, color: DARK });
    y -= 14;
  };

  const dateStr = (d: Date | string | null): string => {
    if (!d) return "—";
    const date = typeof d === "string" ? new Date(d) : d;
    if (Number.isNaN(date.getTime())) return "—";
    return date.toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
  };

  // ─── HEADER ───
  const headerTop = y;
  const companyName = bs.companyName || "Zorro Tech";
  // El nombre no debe invadir la columna derecha (EXPEDIENTE / código / fecha).
  const rightColX = PAGE_W - MARGIN - 160;
  const headerRightWidth = PAGE_W - MARGIN - rightColX;
  const logoData = await tryLoadLogo(bs.logoUrl, organizationId);
  let logoDrawn = false;
  let leftContentBottom = headerTop - 20;
  if (logoData && (logoData.mime === "image/png" || logoData.mime === "image/jpeg")) {
    try {
      const img =
        logoData.mime === "image/png"
          ? await doc.embedPng(logoData.data)
          : await doc.embedJpg(logoData.data);
        const scale = Math.min(300 / img.width, 110 / img.height);
        const width = img.width * scale;
        const height = img.height * scale;
        page.drawImage(img, {
          x: MARGIN,
          y: headerTop - height + 2,
          width,
          height,
        });
        // Si hay logo, no repetir el nombre debajo: el logo ya representa la
        // marca y ocupa el espacio con un tamaño legible.
        leftContentBottom = headerTop - height - 6;
        logoDrawn = true;
    } catch {
      logoDrawn = false;
    }
  }
  if (!logoDrawn) {
    const company = fitLines(bold, companyName, 18, rightColX - MARGIN - 12, 3, 8);
    company.lines.forEach((l, index) => {
      page.drawText(l, { x: MARGIN, y: headerTop - index * (company.size + 2), size: company.size, font: bold, color: DARK });
    });
    leftContentBottom = headerTop - company.lines.length * (company.size + 2);
  }

  const headerRight = (value: string, baseline: number, font: typeof regular, size: number, color: typeof DARK) => {
    const fitted = fitText(font, clean(value), size, headerRightWidth, 7);
    page.drawText(fitted.text, { x: rightColX, y: baseline, size: fitted.size, font, color });
  };
  headerRight("EXPEDIENTE DE PROYECTO", headerTop, bold, 13, DARK);
  headerRight(project.code, headerTop - 14, regular, 9, GRAY);
  headerRight(`Actualizado: ${dateStr(project.updatedAt)}`, headerTop - 27, regular, 9, GRAY);
  const ruleY = pdfHeaderRuleY(leftContentBottom, headerTop - 31, 10);
  page.drawLine({
    start: { x: MARGIN, y: ruleY },
    end: { x: PAGE_W - MARGIN, y: ruleY },
    color: ACCENT,
    thickness: 1,
  });
  // Deja un margen real bajo el encabezado: el folio y la fecha no chocan con el filete.
  y = ruleY - 24;

  // ─── TÍTULO + RESUMEN ───
  const projectTitleLines = wrapText(project.name, bold, 16, CONTENT_W);
  checkPage(projectTitleLines.length * 20 + 34);
  for (const l of projectTitleLines) {
    page.drawText(clean(l), { x: MARGIN, y, size: 16, font: bold, color: DARK });
    y -= 20;
  }
  y -= 4;
  const summaryGap = 14;
  const summaryColW = (CONTENT_W - summaryGap * 2) / 3;
  const summary = [
    `Tipo: ${typeLabel}`,
    `Estado: ${PROJECT_STATUS_LABELS[status] ?? status}`,
    `Avance: ${project.avance}%`,
  ];
  summary.forEach((value, index) => {
    const x = MARGIN + index * (summaryColW + summaryGap);
    const fitted = fitText(bold, clean(value), 10, summaryColW, 7);
    page.drawText(fitted.text, { x, y, size: fitted.size, font: bold, color: DARK });
  });
  y -= 24;

  // ─── DATOS GENERALES (2 columnas; omitir campos sin información) ───
  checkPage(110);
  const leftCol = MARGIN;
  const rightCol = MARGIN + CONTENT_W / 2 + 10;

  const leftEntries: [string, string][] = ([
    ["Servicio", project.service ?? ""],
    ["Prioridad", project.prioridad ?? ""],
    ["Riesgo", project.riesgo ?? ""],
    ["Progreso", `${completed} de ${defs.length} pasos completados (${project.avance}%)`],
  ] as [string, string][]).filter((entry) => entry[1].trim().length > 0);
  const rightEntries: [string, string][] = ([
    ["Cliente", contact ? `${contact.name ?? "Sin nombre"}${contact.phone ? ` · ${contact.phone}` : ""}` : ""],
    ["Responsable", assignee ? assignee.name || assignee.email : ""],
    ["Inicio", dateStr(project.startDate)],
    ["Término", dateStr(project.endDate)],
  ] as [string, string][]).filter((entry) => entry[1].trim().length > 0 && entry[1] !== "—");
  const leftWrapped = leftEntries.map(([key, value]) => ({
    key,
    lines: wrapText(value || "—", regular, 10, CONTENT_W / 2 - 20),
  }));
  const rightWrapped = rightEntries.map(([key, value]) => ({
    key,
    lines: wrapText(value || "—", regular, 10, CONTENT_W / 2 - 20),
  }));
  const entriesHeight = (entries: typeof leftWrapped) => entries.reduce((height, entry) => height + 12 + entry.lines.length * 13 + 4, 0);
  checkPage(16 + Math.max(entriesHeight(leftWrapped), entriesHeight(rightWrapped)) + 8);
  if (leftEntries.length) page.drawText("DATOS GENERALES", { x: leftCol, y, size: 9, font: bold, color: DARK });
  if (rightEntries.length) page.drawText("PARTES Y FECHAS", { x: rightCol, y, size: 9, font: bold, color: DARK });
  y -= 16;
  const startY = y;
  let leftY = startY;
  for (const entry of leftWrapped) {
    page.drawText(clean(entry.key), { x: leftCol, y: leftY, size: 8, font: bold, color: GRAY });
    leftY -= 12;
    for (const l of entry.lines) {
      page.drawText(clean(l), { x: leftCol, y: leftY, size: 10, font: regular, color: DARK });
      leftY -= 13;
    }
    leftY -= 4;
  }
  y = startY;
  for (const entry of rightWrapped) {
    page.drawText(clean(entry.key), { x: rightCol, y, size: 8, font: bold, color: GRAY });
    y -= 12;
    for (const l of entry.lines) {
      page.drawText(clean(l), { x: rightCol, y, size: 10, font: regular, color: DARK });
      y -= 13;
    }
    y -= 4;
  }
  y = Math.min(y, leftY) - 8;

  // ─── DESCRIPCIÓN ───
  if (project.notas?.trim()) {
    label("DESCRIPCIÓN");
    line(project.notas, regular, 9, GRAY);
    y -= 6;
  }

  // ─── PRODUCTOS / SERVICIOS ───
  if (items.length) {
    // Importes alineados al borde derecho de su columna: antes arrancaban en
    // una x fija y un total de cinco cifras ya salía del margen.
    const descW = 300;
    const qtyRight = MARGIN + 342;
    const unitRight = MARGIN + 414;
    const totalRight = PAGE_W - MARGIN - 8;
    const cell = (text: string, right: number, maxWidth: number, baseline: number, font: typeof regular, color: typeof DARK, size = 10) => {
      const fitted = fitText(font, clean(text), size, maxWidth);
      page.drawText(fitted.text, { x: right - textWidth(font, fitted.text, fitted.size), y: baseline, size: fitted.size, font, color });
    };
    const drawItemsHeader = () => {
      page.drawRectangle({ x: MARGIN, y: y - 4, width: CONTENT_W, height: 20, color: HEADER_BG });
      page.drawText("Descripción", { x: MARGIN + 8, y: y + 2, size: 9, font: bold, color: HEADER_INK });
      cell("Cant.", qtyRight, 40, y + 2, bold, HEADER_INK, 9);
      cell("P. Unit.", unitRight, 60, y + 2, bold, HEADER_INK, 9);
      cell("Total", totalRight, 60, y + 2, bold, HEADER_INK, 9);
      y -= 24;
    };

    checkPage(70);
    page.drawText("PRODUCTOS / SERVICIOS", { x: MARGIN, y, size: 10, font: bold, color: DARK });
    y -= 16;

    // Cabecera de tabla (mismo estilo que el resto del documento)
    drawItemsHeader();

    const subtotals = new Map<string, number>();
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const amount = item.quantity * item.unitPrice;
      subtotals.set(item.currency, (subtotals.get(item.currency) ?? 0) + amount);

      const rowLines = [
        ...wrapText(item.name, bold, 11, descW).map((text) => ({ text, font: bold, size: 11, color: DARK, h: 14 })),
        ...(item.description ? wrapParagraphs(item.description, regular, 8, descW) : [])
          .map((text) => ({ text, font: regular, size: 8, color: GRAY, h: 10 })),
      ];
      const rowH = Math.max(rowLines.reduce((sum, l) => sum + l.h, 0) + 12, 30);
      const roomLeft = () => y - (MARGIN + 40) - 10;
      const nextPage = () => {
        page = doc.addPage([PAGE_W, PAGE_H]);
        y = PAGE_H - MARGIN;
        drawItemsHeader();
      };
      // La fila entera pasa a la hoja siguiente; solo si ni ahí cabe, se parte.
      const fullPage = PAGE_H - MARGIN * 2 - 40 - 34;
      if (rowH > roomLeft() && (rowH <= fullPage || roomLeft() < 110)) nextPage();

      let shown = 0;
      do {
        if (shown > 0) nextPage();
        const rest = rowLines.slice(shown);
        const lines = rest.slice(0, Math.max(1, linesThatFit(rest.map((l) => l.h), roomLeft() - 12)));
        const height = lines.length === rowLines.length ? rowH : lines.reduce((sum, l) => sum + l.h, 0) + 12;
        if (i % 2 === 0) {
          page.drawRectangle({ x: MARGIN, y: y - height + 12, width: CONTENT_W, height, color: ROW_ALT });
        }
        let textY = y;
        for (const l of lines) {
          page.drawText(l.text, { x: MARGIN + 8, y: textY, size: l.size, font: l.font, color: l.color });
          textY -= l.h;
        }
        if (shown === 0) {
          cell(String(item.quantity), qtyRight, 30, y, regular, DARK);
          cell(money(item.unitPrice, item.currency), unitRight, unitRight - qtyRight - 8, y, regular, DARK);
          cell(money(amount, item.currency), totalRight, totalRight - unitRight - 8, y, bold, DARK);
        }
        y -= height;
        shown += lines.length;
      } while (shown < rowLines.length);
    }

    // Total de la sección
    y -= 6;
    const totalRows = Math.max(1, subtotals.size);
    const totalBoxH = 12 + totalRows * 14;
    checkPage(totalBoxH + 10);
    const totalLabelX = MARGIN + 330;
    page.drawRectangle({
      x: totalLabelX - 8,
      y: y - totalBoxH + 14,
      width: PAGE_W - MARGIN - totalLabelX + 8,
      height: totalBoxH,
      color: HEADER_BG,
    });
    let totalY = y - 3;
    for (const [currency, amount] of subtotals) {
      const totalLabel = subtotals.size > 1 ? `TOTAL ${currency}:` : "TOTAL:";
      page.drawText(totalLabel, { x: totalLabelX, y: totalY, size: 10, font: bold, color: HEADER_INK });
      cell(money(amount, currency), totalRight, totalRight - totalLabelX - textWidth(bold, totalLabel, 10) - 10, totalY, bold, HEADER_INK);
      totalY -= 14;
    }
    y -= totalBoxH + 12;
  }

  // ─── PASOS DEL EXPEDIENTE ───
  checkPage(60);
  page.drawText("PROCESO DEL PROYECTO", { x: MARGIN, y, size: 10, font: bold, color: DARK });
  y -= 16;

  stepResult.steps.forEach((step, index) => {
    // Los datos generales ya están presentados arriba con nombres legibles.
    // No imprimir su payload técnico (IDs de contacto/usuario) en el expediente.
    if (step.key === "general") return;

    checkPage(40);
    page.drawRectangle({
      x: MARGIN,
      y: y - 6,
      width: CONTENT_W,
      height: 20,
      color: HEADER_BG,
    });
    const labelX = MARGIN + 8;
    const statusText =
      step.status === "completado" ? "Completado" : step.status === "en_proceso" ? "En proceso" : "Pendiente";
    const statusWidth = textWidth(regular, statusText, 9);
    const labelWidth = PAGE_W - MARGIN - 74 - labelX - 12;
    const fittedLabel = fitText(bold, clean(`${index + 1}. ${step.label}`), 9, labelWidth, 6);
    page.drawText(fittedLabel.text, {
      x: labelX,
      y,
      size: fittedLabel.size,
      font: bold,
      color: HEADER_INK,
    });
    page.drawText(statusText, {
          x: PAGE_W - MARGIN - statusWidth - 8,
      y,
      size: 9,
      font: regular,
      color: HEADER_INK,
    });
    y -= 26;

    if (step.fields.length && step.status !== "pendiente") {
      for (const field of step.fields) {
        const text = formatFieldValue(field, step.data[field.key]);
        if (!text) continue;
        checkPage(30);
        for (const l of wrapText(field.label, bold, 8, CONTENT_W - 24)) {
          page.drawText(l, { x: MARGIN + 8, y, size: 8, font: bold, color: GRAY });
          y -= 11;
        }
        for (const l of wrapParagraphs(text, regular, 9, CONTENT_W - 24)) {
          checkPage(12);
          page.drawText(l, { x: MARGIN + 8, y, size: 9, font: regular, color: DARK });
          y -= 12;
        }
        y -= 3;
      }
    } else if (step.fields.length) {
      page.drawText("Sin información capturada", {
        x: MARGIN + 8,
        y,
        size: 9,
        font: regular,
        color: GRAY,
      });
      y -= 14;
    }
    y -= 6;
  });

  // ─── TAREAS ───
  if (tasks.length) {
    const done = tasks.filter((t) => t.estado === "terminado").length;
    label("TAREAS");
    line(`Total: ${tasks.length} · Terminadas: ${done} · Pendientes: ${tasks.length - done}`);

    for (const task of tasks) {
      const statusText = task.estado === "terminado" ? "Terminada" : "Pendiente";
      const statusColor = task.estado === "terminado" ? rgb(0.12, 0.48, 0.28) : rgb(0.62, 0.39, 0.08);
      const priorityText = task.priority
        ? task.priority.charAt(0).toUpperCase() + task.priority.slice(1)
        : "Normal";
      const assignee = task.assigneeId ? taskAssigneeById.get(task.assigneeId) : undefined;
      const metadata = [
        task.dueDate ? `Entrega: ${dateStr(task.dueDate)}` : "",
        assignee ? `Responsable: ${assignee.name || assignee.email}` : "",
      ].filter(Boolean).join(" · ");
      const description = task.description?.trim();
      const titleLines = wrapText(task.title, bold, 10, CONTENT_W - 12);
      const metadataLines = metadata ? wrapText(metadata, regular, 8, CONTENT_W - 12) : [];
      const descriptionLines = description ? wrapParagraphs(description, regular, 9, CONTENT_W - 24) : [];
      // Una tarea más larga que media hoja no se reserva entera: dejaría un hueco.
      const required = Math.min(
        titleLines.length * 14 + 16 + metadataLines.length * 12 +
          (description ? 12 + descriptionLines.length * 13 : 0) + 12,
        (PAGE_H - MARGIN * 2) / 2
      );

      // Reservar el bloque antes de empezarlo; las líneas extensas siguen
      // verificando el espacio individualmente y pueden continuar en otra página.
      checkPage(required);
      for (const titleLine of titleLines) {
        checkPage(14);
        page.drawText(clean(titleLine), { x: MARGIN + 8, y, size: 10, font: bold, color: DARK });
        y -= 13;
      }
      checkPage(14);
      page.drawText(`[${statusText}]`, { x: MARGIN + 8, y, size: 8, font: bold, color: statusColor });
      page.drawText(`Prioridad: ${clean(priorityText)}`, {
        x: MARGIN + 88,
        y,
        size: 8,
        font: regular,
        color: GRAY,
      });
      y -= 12;

      if (metadata) line(metadata, regular, 8, GRAY, MARGIN + 8);
      if (description) {
        checkPage(14);
        page.drawText("Descripción", { x: MARGIN + 8, y, size: 8, font: bold, color: GRAY });
        y -= 11;
        line(description, regular, 9, DARK, MARGIN + 8);
      }
      y -= 8;
    }
  }

  // ─── FOOTER ───
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const p = pages[i]!;
    p.drawLine({
      start: { x: MARGIN, y: 42 },
      end: { x: PAGE_W - MARGIN, y: 42 },
      color: LIGHT_GRAY,
      thickness: 0.5,
    });
    const parts: string[] = [];
    if (bs.email) parts.push(bs.email);
    if (bs.phone) parts.push(bs.phone);
    if (bs.rfc) parts.push(`RFC: ${bs.rfc}`);
    if (bs.address) parts.push(bs.address);
    if (bs.website) parts.push(bs.website);
    if (parts.length) {
      drawFooterInfo(p, regular, parts.join("   |   "), { x: MARGIN, y: 30, maxWidth: CONTENT_W - 100, color: GRAY });
    }
    p.drawText(`${project.code}  ·  ${i + 1} / ${pages.length}`, {
      x: PAGE_W - MARGIN - 90,
      y: 30,
      size: 8,
      font: regular,
      color: GRAY,
    });
  }

  return { bytes: await doc.save(), filename: `${project.code}.pdf` };
}
