export type DatosContratoCorretaje = Record<string, string>;
export type ContractKind = "corretaje" | "colaboracion";

export type ContractParagraph = {
  kind: "section" | "declaration" | "clause" | "body" | "closing";
  runs: { text: string; bold?: boolean }[];
};

export type ContractSignature = { role: string; name: string };
export type ContractSignatureGroup = ContractSignature[];
export type ContractDocument = {
  title: string;
  paragraphs: ContractParagraph[];
  signatures: ContractSignatureGroup[];
  annexes: { title: string; paragraphs: ContractParagraph[] }[];
};

export type CampoContrato = {
  clave: string;
  etiqueta: string;
  origen: "cliente" | "negocio" | "contrato";
  tipo?: "texto" | "fecha" | "area";
  required?: boolean;
};

export type SeccionContrato = {
  id: string;
  titulo: string;
  descripcion: string;
  campos: CampoContrato[];
};

export const SECCIONES_CONTRATO: SeccionContrato[] = [
  {
    id: "partes",
    titulo: "Partes",
    descripcion: "Identificación y representación de quienes firman.",
    campos: [
      { clave: "CORREDORA", etiqueta: "Nombre legal de la corredora", origen: "negocio" },
      { clave: "RFC_CORREDORA", etiqueta: "RFC de la corredora", origen: "negocio" },
      { clave: "REPRESENTANTE_CORREDORA", etiqueta: "Representante legal de la corredora", origen: "negocio", required: false },
      { clave: "DOMICILIO_CORREDORA", etiqueta: "Domicilio de la corredora", origen: "negocio" },
      { clave: "TELEFONOS_CORREDORA", etiqueta: "Teléfono de la corredora", origen: "negocio" },
      { clave: "COMPRADOR", etiqueta: "Nombre completo del comprador", origen: "cliente" },
      { clave: "RFC_COMPRADOR", etiqueta: "RFC del comprador", origen: "cliente" },
      { clave: "REPRESENTANTE_COMPRADOR", etiqueta: "Representante legal del comprador", origen: "cliente", required: false },
      { clave: "DOMICILIO", etiqueta: "Domicilio del comprador", origen: "cliente" },
      { clave: "TELEFONO", etiqueta: "Teléfono del comprador", origen: "cliente" },
    ],
  },
  {
    id: "declaraciones",
    titulo: "Declaraciones",
    descripcion: "Datos personales y descripción de la operación.",
    campos: [
      { clave: "NACIMIENTO", etiqueta: "Fecha de nacimiento", origen: "cliente", tipo: "fecha" },
      { clave: "LUGAR_NACIMIENTO", etiqueta: "Lugar de nacimiento", origen: "cliente" },
      { clave: "OCUPACION", etiqueta: "Ocupación", origen: "cliente" },
      { clave: "ESTADO_CIVIL", etiqueta: "Estado civil", origen: "cliente" },
      { clave: "EMPRESA", etiqueta: "Empresa titular del crédito", origen: "contrato" },
      { clave: "INMUEBLE", etiqueta: "Inmueble en garantía", origen: "contrato" },
    ],
  },
  {
    id: "contraprestaciones",
    titulo: "Contraprestaciones",
    descripcion: "Importes y fechas pactadas.",
    campos: [
      { clave: "MONTO", etiqueta: "Monto total", origen: "contrato" },
      { clave: "ENGANCHE", etiqueta: "Enganche", origen: "contrato" },
      { clave: "SALDO", etiqueta: "Saldo", origen: "contrato" },
      { clave: "FECHA_LIMITE", etiqueta: "Fecha límite de pago", origen: "contrato", tipo: "fecha" },
    ],
  },
  {
    id: "plazo-firma",
    titulo: "Plazo y firma",
    descripcion: "Vigencia, lugar y fecha de firma.",
    campos: [
      { clave: "VIGENCIA", etiqueta: "Vigencia hasta", origen: "contrato", tipo: "fecha" },
      { clave: "CIUDAD", etiqueta: "Ciudad de firma y jurisdicción", origen: "contrato" },
      { clave: "ESTADO_JURISDICCION", etiqueta: "Estado de jurisdicción", origen: "contrato" },
      { clave: "FECHA_FIRMA", etiqueta: "Fecha de firma", origen: "contrato", tipo: "fecha" },
    ],
  },
  {
    id: "firmas",
    titulo: "Firmas y cláusulas adicionales",
    descripcion: "Testigos y términos adicionales acordados.",
    campos: [
      { clave: "TESTIGO_UNO", etiqueta: "Testigo 1", origen: "contrato" },
      { clave: "TESTIGO_DOS", etiqueta: "Testigo 2", origen: "contrato" },
      { clave: "CLAUSULAS_ADICIONALES", etiqueta: "Cláusulas adicionales", origen: "contrato", tipo: "area", required: false },
      { clave: "ANEXOS", etiqueta: "Anexos", origen: "contrato", tipo: "area", required: false },
    ],
  },
];

const COLABORACION_REQUIRED = [
  ["PARTICIPANTE_VICTOR", "Participante 1"],
  ["PARTICIPANTE_EFRAIN", "Participante 2"],
  ["PARTICIPANTE_AXEL", "Participante 3"],
  ["NOMBRE_OPERACION", "Nombre comercial"],
  ["GIRO_OPERACION", "Giro de la operación"],
  ["DOMICILIO_OPERACION", "Domicilio de oficina"],
  ["PORCENTAJE_VICTOR", "Porcentaje del participante 1"],
  ["PORCENTAJE_EFRAIN", "Porcentaje del participante 2"],
  ["PORCENTAJE_AXEL", "Porcentaje del participante 3"],
  ["CIUDAD", "Ciudad de firma"],
  ["FECHA_FIRMA", "Fecha de firma"],
] as const;

const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const UNITS = ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho", "diecinueve"];
const TENS: Record<number, string> = { 20: "veinte", 30: "treinta", 40: "cuarenta", 50: "cincuenta", 60: "sesenta", 70: "setenta", 80: "ochenta", 90: "noventa" };
const HUNDREDS = ["", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos", "seiscientos", "setecientos", "ochocientos", "novecientos"];

function missing(label: string) { return `[PENDIENTE: ${label.toLocaleUpperCase("es-MX")}]`; }
function value(data: DatosContratoCorretaje, key: string, label: string) {
  const raw = data[key]?.trim();
  if (!raw) return missing(label);
  if (key.startsWith("RFC_") && !/^[A-ZÑ&0-9]{12,13}$/i.test(raw)) return missing(label);
  if (["NACIMIENTO", "FECHA_LIMITE", "VIGENCIA", "FECHA_FIRMA"].includes(key) && !validDate(raw)) return missing(label);
  return raw;
}
function validDate(value: string | undefined): boolean {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function fechaLegible(value: string): string {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value;
  const [, year, month, day] = match;
  return `${Number(day)} de ${MONTHS[Number(month) - 1] ?? missing("mes")} de ${year}`;
}

function numeroEnLetras(n: number): string {
  if (!Number.isFinite(n) || n < 0 || n >= 1_000_000_000) return "";
  if (n < 20) return UNITS[n] ?? "";
  if (n < 100) {
    const tens = Math.floor(n / 10) * 10;
    const unit = n % 10;
    if (tens === 20 && unit) return `veinti${UNITS[unit]}`;
    return `${TENS[tens] ?? ""}${unit ? ` y ${UNITS[unit]}` : ""}`;
  }
  if (n === 100) return "cien";
  if (n < 1000) return `${HUNDREDS[Math.floor(n / 100)]} ${n % 100 ? numeroEnLetras(n % 100) : ""}`.trim();
  if (n < 1_000_000) {
    const thousands = Math.floor(n / 1000);
    const rest = n % 1000;
    return `${thousands === 1 ? "mil" : `${numeroEnLetras(thousands)} mil`}${rest ? ` ${numeroEnLetras(rest)}` : ""}`;
  }
  const millions = Math.floor(n / 1_000_000);
  const rest = n % 1_000_000;
  return `${millions === 1 ? "un millón" : `${numeroEnLetras(millions)} millones`}${rest ? ` ${numeroEnLetras(rest)}` : ""}`;
}

function amountInWords(raw: string, currency: string): string {
  const normalized = raw.trim().replace(/,/g, "");
  const numeric = normalized.match(/-?\d+(?:\.\d+)?/)?.[0];
  const amount = numeric ? Number.parseFloat(numeric) : Number.NaN;
  if (!Number.isFinite(amount) || amount < 0) return missing("importe válido");
  const totalCents = Math.round(amount * 100);
  const whole = Math.floor(totalCents / 100);
  const cents = totalCents % 100;
  const code = currency.trim().toUpperCase();
  if (!code || code.startsWith("[PENDIENTE:")) {
    return `${numeric} (${numeroEnLetras(whole)} ${String(cents).padStart(2, "0")}/100) ${missing("moneda")}`;
  }
  const unit = code === "USD" ? "dólares" : code === "EUR" ? "euros" : code === "MXN" ? "pesos" : code;
  const centUnit = code === "USD" ? "centavos de dólar" : code === "EUR" ? "céntimos de euro" : "centavos";
  const formattedNumeric = new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
  return `${code} ${formattedNumeric} (${numeroEnLetras(whole)} ${unit} ${String(cents).padStart(2, "0")}/100 ${centUnit})`;
}

function nonEmpty(data: DatosContratoCorretaje, key: string, label: string) {
  return data[key]?.trim() ? data[key]!.trim() : missing(label);
}

function fieldIsMissing(field: CampoContrato, data: DatosContratoCorretaje): boolean {
  const raw = data[field.clave]?.trim();
  if (!raw) return true;
  if (field.tipo === "fecha" && !validDate(raw)) return true;
  if (field.clave.startsWith("RFC_") && !/^[A-ZÑ&0-9]{12,13}$/i.test(raw)) return true;
  if (["MONTO", "ENGANCHE", "SALDO"].includes(field.clave)) {
    const numeric = Number.parseFloat(raw.replace(/,/g, "").match(/-?\d+(?:\.\d+)?/)?.[0] ?? "NaN");
    if (!Number.isFinite(numeric) || numeric < 0) return true;
  }
  return false;
}

export function camposPendientes(data: DatosContratoCorretaje): { clave: string; etiqueta: string }[] {
  const fields = SECCIONES_CONTRATO.flatMap((section) => section.campos)
    .filter((field) => field.required !== false && fieldIsMissing(field, data))
    .map((field) => ({ clave: field.clave, etiqueta: field.etiqueta }));
  if (!data.MONEDA?.trim()) fields.push({ clave: "MONEDA", etiqueta: "Moneda" });
  return fields;
}

export function camposPendientesColaboracion(data: DatosContratoCorretaje): { clave: string; etiqueta: string }[] {
  const missingFields: { clave: string; etiqueta: string }[] = COLABORACION_REQUIRED.filter(([key]) => {
    if (!data[key]?.trim()) return true;
    if (key === "FECHA_FIRMA") return !validDate(data[key]);
    if (key.startsWith("PORCENTAJE_")) {
      const percent = Number(data[key]);
      return !Number.isFinite(percent) || percent < 0 || percent > 100;
    }
    return false;
  }).map(([clave, etiqueta]) => ({ clave, etiqueta }));
  const percentages = ["PORCENTAJE_VICTOR", "PORCENTAJE_EFRAIN", "PORCENTAJE_AXEL"]
    .map((key) => Number(data[key]));
  const allPercentagesPresent = ["PORCENTAJE_VICTOR", "PORCENTAJE_EFRAIN", "PORCENTAJE_AXEL"].every((key) => Boolean(data[key]?.trim()));
  if (allPercentagesPresent && percentages.every(Number.isFinite) && Math.abs(percentages.reduce((sum, value) => sum + value, 0) - 100) > 0.01) {
    missingFields.push({ clave: "PORCENTAJES_TOTAL", etiqueta: "Porcentajes que sumen 100%" });
  }
  return missingFields;
}

const section = (text: string): ContractParagraph => ({ kind: "section", runs: [{ text, bold: true }] });
const plainBody = (text: string): ContractParagraph => ({ kind: "body", runs: [{ text }] });
function definitions(text: string, terms: string[]): ContractParagraph {
  const runs: ContractParagraph["runs"] = [];
  let cursor = 0;
  const pending = new Set(terms);
  while (pending.size) {
    let match: { term: string; index: number } | null = null;
    for (const term of pending) {
      const index = text.indexOf(term, cursor);
      if (index >= 0 && (!match || index < match.index)) match = { term, index };
    }
    if (!match) break;
    if (match.index > cursor) runs.push({ text: text.slice(cursor, match.index) });
    runs.push({ text: match.term, bold: true });
    cursor = match.index + match.term.length;
    pending.delete(match.term);
  }
  if (cursor < text.length) runs.push({ text: text.slice(cursor) });
  return { kind: "body", runs };
}
const declaration = (number: string, text: string): ContractParagraph => ({ kind: "declaration", runs: [{ text: `${number}. `, bold: true }, { text }] });
const clause = (number: string, title: string, text: string): ContractParagraph => ({ kind: "clause", runs: [{ text: `${number}. ${title.toUpperCase()}. `, bold: true }, { text }] });
const closing = (text: string): ContractParagraph => ({ kind: "closing", runs: [{ text }] });

function annexesFromText(raw: string | undefined): ContractDocument["annexes"] {
  if (!raw?.trim()) return [];
  return raw.trim().split(/\r?\n\s*\r?\n/).map((block, index) => {
    const lines = block.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const first = lines[0] ?? "";
    const titled = /^t[ií]tulo\s*:\s*/i.test(first);
    const title = titled ? first.replace(/^t[ií]tulo\s*:\s*/i, "").trim() : first.startsWith("ANEXO ") ? first : first || `ANEXO ${index + 1}`;
    const content = lines.slice(1);
    return { title, paragraphs: content.map((line) => ({ kind: "body" as const, runs: [{ text: line }] })) };
  });
}

export function buildContratoCorretaje(data: DatosContratoCorretaje): ContractDocument {
  const date = validDate(data.FECHA_FIRMA) ? fechaLegible(data.FECHA_FIRMA!) : missing("fecha de firma");
  const birthDate = validDate(data.NACIMIENTO) ? fechaLegible(data.NACIMIENTO!) : missing("fecha de nacimiento");
  const deadline = validDate(data.FECHA_LIMITE) ? fechaLegible(data.FECHA_LIMITE!) : missing("fecha límite de pago");
  const expiry = validDate(data.VIGENCIA) ? fechaLegible(data.VIGENCIA!) : missing("vigencia");
  const currency = data.MONEDA?.trim() || missing("moneda");
  const repBuyer = data.REPRESENTANTE_COMPRADOR?.trim();
  const repBroker = data.REPRESENTANTE_CORREDORA?.trim();
  const amount = (key: string, label: string) => data[key]?.trim() ? amountInWords(data[key]!, currency) : missing(label);
  const extra = data.CLAUSULAS_ADICIONALES?.trim();
  const paragraphs: ContractParagraph[] = [
    definitions(`En ${value(data, "CIUDAD", "ciudad de firma")}, ${date}, comparecen ${value(data, "CORREDORA", "nombre legal de la corredora")}, RFC ${value(data, "RFC_CORREDORA", "RFC de la corredora")}${repBroker ? `, representada por ${repBroker}` : ""}, con domicilio en ${value(data, "DOMICILIO_CORREDORA", "domicilio de la corredora")}, en adelante "LA CORREDORA"; y ${value(data, "COMPRADOR", "nombre completo del comprador")}, RFC ${value(data, "RFC_COMPRADOR", "RFC del comprador")}${repBuyer ? `, representado por ${repBuyer}` : ""}, con domicilio en ${value(data, "DOMICILIO", "domicilio del comprador")}, en adelante "EL COMPRADOR"; conjuntamente, "LAS PARTES".`, ["LA CORREDORA", "EL COMPRADOR", "LAS PARTES"]),
    section("DECLARACIONES"),
    declaration("I", `Declara LA CORREDORA que sus datos de identificación, domicilio y contacto son los indicados en la comparecencia${repBroker ? ` y actúa representada por ${repBroker}` : ""}.`),
    declaration("II", `Declara EL COMPRADOR que sus datos de identificación, domicilio y contacto son los indicados en la comparecencia; su fecha de nacimiento es ${birthDate}, su lugar de nacimiento es ${value(data, "LUGAR_NACIMIENTO", "lugar de nacimiento")}, su ocupación es ${value(data, "OCUPACION", "ocupación")} y su estado civil es ${value(data, "ESTADO_CIVIL", "estado civil")}.`),
    declaration("III", `Declaran LAS PARTES que celebran este contrato de manera voluntaria y que desean documentar el servicio de corretaje relacionado con ${value(data, "EMPRESA", "empresa titular del crédito")} y el inmueble descrito como ${value(data, "INMUEBLE", "inmueble en garantía")}.`),
    section("CLÁUSULAS"),
    clause("PRIMERA", "Objeto", `LA CORREDORA prestará los servicios de corretaje acordados por LAS PARTES para la operación descrita en las declaraciones. El alcance específico es: ${value(data, "EMPRESA", "empresa titular del crédito")} y ${value(data, "INMUEBLE", "inmueble en garantía")}.`),
    clause("SEGUNDA", "Contraprestación", `El monto total pactado es ${amount("MONTO", "monto total")}. El enganche es ${amount("ENGANCHE", "enganche")} y el saldo es ${amount("SALDO", "saldo")}. La fecha límite de pago es ${deadline}.`),
    clause("TERCERA", "Vigencia", `El contrato tendrá vigencia hasta ${expiry}, salvo modificación escrita firmada por LAS PARTES.`),
    clause("CUARTA", "Obligaciones", "LAS PARTES cumplirán las obligaciones que hayan aceptado en este instrumento y conservarán los comprobantes y comunicaciones relacionados con la operación."),
    clause("QUINTA", "Modificaciones", "Toda modificación deberá constar por escrito y contar con la aceptación de LAS PARTES."),
    clause("SEXTA", "Jurisdicción", `Para la interpretación y cumplimiento de este contrato, LAS PARTES señalan como lugar y jurisdicción ${value(data, "CIUDAD", "ciudad de jurisdicción")}${data.ESTADO_JURISDICCION?.trim() ? `, ${data.ESTADO_JURISDICCION.trim()}` : ""}.`),
  ];
  if (extra) {
    const [first, ...rest] = extra.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    paragraphs.push(clause("SÉPTIMA", "Cláusulas adicionales", first ?? extra));
    paragraphs.push(...rest.map(plainBody));
  }
  paragraphs.push(closing(`Leído el presente contrato, LAS PARTES lo firman en ${value(data, "CIUDAD", "ciudad de firma")}, el ${date}.`));

  const signatures: ContractSignatureGroup[] = [
    [
      { role: repBroker ? "Representante legal de LA CORREDORA" : "LA CORREDORA", name: nonEmpty(data, repBroker ? "REPRESENTANTE_CORREDORA" : "CORREDORA", repBroker ? "representante de la corredora" : "nombre de la corredora") },
      { role: repBuyer ? "Representante legal de EL COMPRADOR" : "EL COMPRADOR", name: nonEmpty(data, repBuyer ? "REPRESENTANTE_COMPRADOR" : "COMPRADOR", repBuyer ? "representante del comprador" : "nombre del comprador") },
    ],
    [
      { role: "TESTIGO 1", name: nonEmpty(data, "TESTIGO_UNO", "nombre del testigo 1") },
      { role: "TESTIGO 2", name: nonEmpty(data, "TESTIGO_DOS", "nombre del testigo 2") },
    ],
  ];
  return { title: "CONTRATO DE CORRETAJE", paragraphs, signatures, annexes: annexesFromText(data.ANEXOS) };
}

export function buildContratoColaboracion(data: DatosContratoCorretaje): ContractDocument {
  const people = [
    ["PARTICIPANTE_VICTOR", "REPRESENTANTE_VICTOR", "PORCENTAJE_VICTOR", "Participante 1"],
    ["PARTICIPANTE_EFRAIN", "REPRESENTANTE_EFRAIN", "PORCENTAJE_EFRAIN", "Participante 2"],
    ["PARTICIPANTE_AXEL", "REPRESENTANTE_AXEL", "PORCENTAJE_AXEL", "Participante 3"],
  ] as const;
  const city = value(data, "CIUDAD", "ciudad de firma");
  const date = validDate(data.FECHA_FIRMA) ? fechaLegible(data.FECHA_FIRMA!) : missing("fecha de firma");
  const operation = value(data, "NOMBRE_OPERACION", "nombre comercial");
  const business = value(data, "GIRO_OPERACION", "giro de la operación");
  const address = value(data, "DOMICILIO_OPERACION", "domicilio de oficina");
  const percentages = people.map(([, , percentage]) => Number(data[percentage]));
  const percentageTotal = people.every(([, , key]) => Boolean(data[key]?.trim())) && percentages.every(Number.isFinite)
    ? `${percentages.reduce((sum, percentage) => sum + percentage, 0)}%`
    : missing("porcentajes completos");
  const paragraphs: ContractParagraph[] = [
    definitions(`En ${city}, a ${date}, comparecen ${people.map(([name, representative]) => `${value(data, name, "nombre del participante")}${data[representative]?.trim() ? `, representado por ${data[representative]!.trim()}` : ""}`).join(", ")}, a quienes en lo sucesivo se denominará "LOS PARTICIPANTES".`, ["LOS PARTICIPANTES"]),
    section("DECLARACIONES"),
    declaration("I", `Declaran LOS PARTICIPANTES que desean colaborar en ${operation}, cuyo giro es ${business}, con domicilio de operación en ${address}.`),
    declaration("II", "Declaran que los porcentajes y responsabilidades establecidos en este convenio son los acordados por ellos y que las cantidades se distribuirán conforme a los registros de operaciones y cobros."),
    section("CLÁUSULAS"),
    clause("PRIMERA", "Objeto", `El presente convenio establece las condiciones de colaboración para ${operation} y la operación descrita por LOS PARTICIPANTES.`),
    clause("SEGUNDA", "Participación económica", `La participación de cada persona será la indicada en la tabla de firmas: ${people.map(([name, , percentage]) => `${value(data, name, "participante")} ${value(data, percentage, "porcentaje de participación")}%`).join("; ")}. El total registrado es ${percentageTotal}.`),
    clause("TERCERA", "Registro y rendición de cuentas", "Los ingresos, egresos, comprobantes y distribuciones deberán registrarse y estar disponibles para revisión de LOS PARTICIPANTES."),
    clause("CUARTA", "Modificaciones", "Toda modificación a este convenio deberá constar por escrito y ser aceptada por LOS PARTICIPANTES."),
    clause("QUINTA", "Jurisdicción", `Para su interpretación y cumplimiento, LOS PARTICIPANTES señalan la jurisdicción de ${city}${data.ESTADO_JURISDICCION?.trim() ? `, ${data.ESTADO_JURISDICCION.trim()}` : ""}.`),
    closing(`Leído el presente convenio, LOS PARTICIPANTES lo firman en ${city}, el ${date}.`),
  ];
  if (data.CLAUSULAS_ADICIONALES?.trim()) {
    const [first, ...rest] = data.CLAUSULAS_ADICIONALES.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    paragraphs.splice(paragraphs.length - 1, 0, clause("SEXTA", "Cláusulas adicionales", first ?? data.CLAUSULAS_ADICIONALES.trim()), ...rest.map(plainBody));
  }
  const signatures: ContractSignatureGroup[] = [
    people.map(([name, representative, percentage, role]) => ({
      role: `${data[representative]?.trim() ? `Representante legal de ${value(data, name, role)}` : role} · ${value(data, percentage, "porcentaje de participación")}%`,
      name: nonEmpty(data, representative, role) === missing(role) ? nonEmpty(data, name, role) : nonEmpty(data, representative, role),
    })),
  ];
  const witnesses = [
    ...(data.TESTIGO_UNO?.trim() ? [{ role: "TESTIGO 1", name: data.TESTIGO_UNO.trim() }] : []),
    ...(data.TESTIGO_DOS?.trim() ? [{ role: "TESTIGO 2", name: data.TESTIGO_DOS.trim() }] : []),
  ];
  if (witnesses.length) signatures.push(witnesses);
  return { title: "CONVENIO PRIVADO DE COLABORACIÓN EMPRESARIAL", paragraphs, signatures, annexes: annexesFromText(data.ANEXOS) };
}

export function renderContractText(document: ContractDocument): string {
  const paragraphs = document.paragraphs.map((paragraph) => paragraph.runs.map((run) => run.text).join(""));
  const signatures = document.signatures.flatMap((group) => group.map((signature) => `${signature.role}\n_______________________________\n${signature.name}`));
  const annexes = document.annexes.flatMap((annex) => [annex.title, ...annex.paragraphs.map((paragraph) => paragraph.runs.map((run) => run.text).join(""))]);
  return [document.title, ...paragraphs, "FIRMAS", ...signatures, ...annexes].join("\n\n");
}

export function renderContratoCorretaje(data: DatosContratoCorretaje): string {
  return renderContractText(buildContratoCorretaje(data));
}

export function renderContratoColaboracion(data: DatosContratoCorretaje): string {
  return renderContractText(buildContratoColaboracion(data));
}
