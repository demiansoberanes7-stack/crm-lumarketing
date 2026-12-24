import { FORMAT_PROPERTY, emptyWorksheet, type SheetColumn, type SpreadsheetContent, type Worksheet } from "./model";
import { cellName, columnName } from "./refs";

/** Plantillas vacías: traen estructura y fórmulas, nunca cifras de ejemplo. */
const STATUS = ["Por iniciar", "En curso", "Cumplido", "En riesgo"];
const CHANNELS = ["Facebook", "Instagram", "TikTok", "Google", "WhatsApp", "Portales", "Referidos", "Otro"];
const ROWS = 40;

const text = (title: string, width = 180): SheetColumn => ({ title, width });
const list = (title: string, options: string[], width = 130): SheetColumn => ({ title, width, type: "dropdown", options });
const date = (title: string): SheetColumn => ({ title, width: 120, type: "calendar" });

type Plan = {
  /** Fórmula de cada columna; `#` es el número de fila y `@` el de la anterior. */
  fill?: Record<string, string>;
  formats?: Record<string, "moneda" | "numero" | "porcentaje">;
  wrap?: string[]; bold?: string[]; rows?: number; filled?: number; data?: Worksheet["data"]; freeze?: number;
};

function table(name: string, columns: SheetColumn[], plan: Plan = {}): Worksheet {
  const rows = plan.rows ?? ROWS;
  const letters = columns.map((_, x) => columnName(x));
  const data: Worksheet["data"] = Array.from({ length: plan.filled ?? rows }, (_, y) =>
    letters.map((letter, x) => plan.data?.[y]?.[x] ?? plan.fill?.[letter]?.replaceAll("#", String(y + 1)).replaceAll("@", String(y)) ?? null));
  const styles: Worksheet["styles"] = {};
  letters.forEach((letter, x) => {
    const style = [
      plan.formats?.[letter] ? `${FORMAT_PROPERTY}: ${plan.formats[letter]}` : "", plan.wrap?.includes(letter) ? "white-space: pre-wrap" : "",
      plan.bold?.includes(letter) ? "font-weight: bold" : "",
    ].filter(Boolean).join("; ");
    if (style) for (let y = 0; y < rows; y++) styles[cellName(x, y)] = style;
  });
  return emptyWorksheet(name, { columns, data, styles, rows, cols: Math.max(columns.length + 2, 8), freeze: plan.freeze ?? 1 });
}

const summary = (name: string, rows: [string, string, ("moneda" | "numero" | "porcentaje")?][]): Worksheet => {
  const sheet = table(name, [text("Indicador", 260), text("Resultado", 160)], { data: rows.map(([label, formula]) => [label, formula]), rows: 20, filled: rows.length, bold: ["B"], freeze: 0 });
  rows.forEach(([, , format], y) => { if (format) sheet.styles[cellName(1, y)] += `; ${FORMAT_PROPERTY}: ${format}`; });
  return sheet;
};

export type Template = { id: string; name: string; description: string; build: () => SpreadsheetContent };

export const TEMPLATES: Template[] = [
  { id: "blanco", name: "Hoja en blanco", description: "Empieza de cero.", build: () => ({ sheets: [emptyWorksheet("Hoja 1")] }) },
  {
    id: "plan", name: "Plan estratégico", description: "Objetivos con meta y avance, acciones con responsable y resumen.",
    build: () => ({ sheets: [
      table("Objetivos", [text("Objetivo", 280), text("Indicador", 200), text("Responsable", 150), text("Meta", 110), text("Actual", 110), text("Avance", 100), date("Fecha límite"), list("Estado", STATUS)],
        { fill: { F: '=SI(D#>0,E#/D#,"")' }, formats: { F: "porcentaje" }, wrap: ["A", "B"] }),
      table("Acciones", [text("Acción", 280), text("Objetivo al que aporta", 240), text("Responsable", 150), date("Inicio"), date("Fin"), list("Prioridad", ["Alta", "Media", "Baja"], 110), list("Estado", STATUS), text("Notas", 260)], { wrap: ["A", "B", "H"] }),
      summary("Resumen", [
        ["Objetivos registrados", `=CONTARA(Objetivos!A1:A${ROWS})`], ["Objetivos cumplidos", `=CONTAR.SI(Objetivos!H1:H${ROWS},"Cumplido")`],
        ["Objetivos en riesgo", `=CONTAR.SI(Objetivos!H1:H${ROWS},"En riesgo")`], ["Avance promedio", `=SI.ERROR(PROMEDIO(Objetivos!F1:F${ROWS}),0)`, "porcentaje"],
        ["Acciones registradas", `=CONTARA(Acciones!A1:A${ROWS})`], ["Acciones cumplidas", `=CONTAR.SI(Acciones!G1:G${ROWS},"Cumplido")`],
        ["Acciones de prioridad alta sin cumplir", `=CONTAR.SI(Acciones!F1:F${ROWS},"Alta")-CONTAR.SI.CONJUNTO(Acciones!F1:F${ROWS},"Alta",Acciones!G1:G${ROWS},"Cumplido")`],
      ]),
    ] }),
  },
  {
    id: "foda", name: "FODA", description: "Fortalezas, oportunidades, debilidades y amenazas, con las estrategias que salen de cruzarlas.",
    build: () => ({ sheets: [
      table("FODA", [text("Fortalezas", 260), text("Oportunidades", 260), text("Debilidades", 260), text("Amenazas", 260)], { wrap: ["A", "B", "C", "D"], freeze: 0, rows: 25, filled: 0 }),
      table("Estrategias", [list("Cruce", ["Fortaleza + Oportunidad", "Debilidad + Oportunidad", "Fortaleza + Amenaza", "Debilidad + Amenaza"], 210), text("Estrategia", 340), text("Responsable", 150), date("Fecha límite"), list("Estado", STATUS)], { wrap: ["B"], filled: 0 }),
    ] }),
  },
  {
    id: "ventas", name: "Embudo y metas de ventas", description: "Meta contra resultado por etapa y por asesor, con conversión entre etapas.",
    build: () => ({ sheets: [
      table("Embudo", [text("Etapa", 220), text("Meta", 110), text("Real", 110), text("Avance", 100), text("Conversión desde la etapa anterior", 230)], {
        data: ["Contactos nuevos", "Contactos calificados", "Citas", "Visitas", "Apartados", "Ventas cerradas"].map((stage, y) => y === 0 ? [stage, null, null, null, ""] : [stage]),
        rows: 20, filled: 6, fill: { D: '=SI(B#>0,C#/B#,"")', E: '=SI(C@>0,C#/C@,"")' }, formats: { D: "porcentaje", E: "porcentaje" },
      }),
      table("Metas por asesor", [text("Asesor", 200), text("Meta de ventas", 150), text("Ventas logradas", 150), text("Falta", 150), text("Avance", 100)],
        { fill: { D: '=SI(B#>0,MAX(B#-C#,0),"")', E: '=SI(B#>0,C#/B#,"")' }, formats: { B: "moneda", C: "moneda", D: "moneda", E: "porcentaje" } }),
      summary("Resumen", [
        ["Meta total del equipo", `=SUMA('Metas por asesor'!B1:B${ROWS})`, "moneda"], ["Ventas logradas", `=SUMA('Metas por asesor'!C1:C${ROWS})`, "moneda"],
        ["Avance del equipo", "=SI(B1>0,B2/B1,0)", "porcentaje"], ["Conversión de contacto a venta", "=SI(Embudo!C1>0,Embudo!C6/Embudo!C1,0)", "porcentaje"],
      ]),
    ] }),
  },
  {
    id: "campanas", name: "Presupuesto de campañas", description: "Cuánto se asignó, cuánto se gastó y cuánto cuesta cada contacto, con resumen por canal.",
    build: () => ({ sheets: [
      table("Campañas", [text("Campaña", 240), list("Canal", CHANNELS), date("Inicio"), date("Fin"), text("Presupuesto", 130), text("Gastado", 130), text("Disponible", 130), text("Contactos", 100), text("Costo por contacto", 150)],
        { fill: { G: '=SI(E#>0,E#-F#,"")', I: '=SI(H#>0,F#/H#,"")' }, formats: { E: "moneda", F: "moneda", G: "moneda", I: "moneda" } }),
      table("Resumen por canal", [text("Canal", 180), text("Presupuesto", 140), text("Gastado", 140), text("Contactos", 110), text("Costo por contacto", 150)], {
        data: [...CHANNELS.map((channel) => [channel]), ["Total", "=SUMA(B1:B8)", "=SUMA(C1:C8)", "=SUMA(D1:D8)"]], rows: 20, filled: CHANNELS.length + 1,
        fill: { B: `=SUMAR.SI(Campañas!$B$1:$B$${ROWS},$A#,Campañas!E$1:E$${ROWS})`, C: `=SUMAR.SI(Campañas!$B$1:$B$${ROWS},$A#,Campañas!F$1:F$${ROWS})`, D: `=SUMAR.SI(Campañas!$B$1:$B$${ROWS},$A#,Campañas!H$1:H$${ROWS})`, E: '=SI(D#>0,C#/D#,"")' },
        formats: { B: "moneda", C: "moneda", E: "moneda" },
      }),
    ] }),
  },
  {
    id: "contenido", name: "Calendario de contenido", description: "Qué se publica, dónde, cuándo y quién lo prepara.",
    build: () => ({ sheets: [
      table("Contenido", [date("Fecha"), list("Canal", CHANNELS), list("Formato", ["Imagen", "Carrusel", "Video", "Historia", "Texto"], 110), text("Tema", 220), text("Texto de la publicación", 320), text("Responsable", 150), list("Estado", ["Idea", "En diseño", "Por aprobar", "Programado", "Publicado"]), text("Enlace", 200)],
        { wrap: ["D", "E"], rows: 60, filled: 0 }),
      summary("Resumen", [["Publicaciones planeadas", "=CONTARA(Contenido!D1:D60)"], ["Publicadas", '=CONTAR.SI(Contenido!G1:G60,"Publicado")'], ["Por aprobar", '=CONTAR.SI(Contenido!G1:G60,"Por aprobar")']]),
    ] }),
  },
  {
    id: "propiedades", name: "Comparativo de propiedades", description: "Precio por metro cuadrado, características y diferencia contra el promedio.",
    build: () => ({ sheets: [
      table("Comparativo", [text("Propiedad", 240), text("Zona", 160), text("Precio", 140), text("m² de terreno", 120), text("m² de construcción", 150), text("Precio por m² construido", 180), text("Contra el promedio", 150), text("Recámaras", 100), text("Baños", 90), text("Ventajas", 240), text("Desventajas", 240)],
        { fill: { F: '=SI(E#>0,C#/E#,"")', G: `=SI(E#>0,F#/PROMEDIO(F$1:F$${ROWS})-1,"")` }, formats: { C: "moneda", F: "moneda", G: "porcentaje" }, wrap: ["J", "K"] }),
      summary("Resumen", [
        ["Propiedades comparadas", `=CONTARA(Comparativo!A1:A${ROWS})`], ["Precio promedio", `=SI.ERROR(PROMEDIO(Comparativo!C1:C${ROWS}),0)`, "moneda"],
        ["Precio promedio por m² construido", `=SI.ERROR(PROMEDIO(Comparativo!F1:F${ROWS}),0)`, "moneda"], ["Precio más bajo", `=MIN(Comparativo!C1:C${ROWS})`, "moneda"], ["Precio más alto", `=MAX(Comparativo!C1:C${ROWS})`, "moneda"],
      ]),
    ] }),
  },
];
