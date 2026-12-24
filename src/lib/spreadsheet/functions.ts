import { normalizeText } from "@/lib/search";

/** Nombres de Excel en español → nombre de la función. Sin acentos: «ÍNDICE» y «INDICE» valen igual. */
const SPANISH: Record<string, string> = {
  SUMA: "SUM", PROMEDIO: "AVERAGE", CONTAR: "COUNT", CONTARA: "COUNTA", "CONTAR.BLANCO": "COUNTBLANK", "CONTAR.SI": "COUNTIF",
  "CONTAR.SI.CONJUNTO": "COUNTIFS", "SUMAR.SI": "SUMIF", "SUMAR.SI.CONJUNTO": "SUMIFS", "PROMEDIO.SI": "AVERAGEIF",
  "PROMEDIO.SI.CONJUNTO": "AVERAGEIFS", "MAX.SI.CONJUNTO": "MAXIFS", "MIN.SI.CONJUNTO": "MINIFS",
  SI: "IF", "SI.ERROR": "IFERROR", "SI.ND": "IFNA", "SI.CONJUNTO": "IFS", CAMBIAR: "SWITCH", Y: "AND", O: "OR", NO: "NOT",
  VERDADERO: "TRUE", FALSO: "FALSE", BUSCARV: "VLOOKUP", BUSCARH: "HLOOKUP", BUSCARX: "XLOOKUP", BUSCAR: "LOOKUP",
  INDICE: "INDEX", COINCIDIR: "MATCH", ELEGIR: "CHOOSE", FILA: "ROW", COLUMNA: "COLUMN",
  HOY: "TODAY", AHORA: "NOW", FECHA: "DATE", ANO: "YEAR", MES: "MONTH", DIA: "DAY", DIASEM: "WEEKDAY", DIAS: "DAYS",
  "NUM.DE.SEMANA": "WEEKNUM", "DIA.LAB": "WORKDAY", "DIAS.LAB": "NETWORKDAYS", "FIN.MES": "EOMONTH", "FECHA.MES": "EDATE", SIFECHA: "DATEDIF",
  HORA: "HOUR", MINUTO: "MINUTE", SEGUNDO: "SECOND",
  REDONDEAR: "ROUND", "REDONDEAR.MAS": "ROUNDUP", "REDONDEAR.MENOS": "ROUNDDOWN", ENTERO: "INT", TRUNCAR: "TRUNC", RESIDUO: "MOD",
  RAIZ: "SQRT", POTENCIA: "POWER", PRODUCTO: "PRODUCT", SUMAPRODUCTO: "SUMPRODUCT", "MULTIPLO.SUPERIOR": "CEILING", "MULTIPLO.INFERIOR": "FLOOR",
  MEDIANA: "MEDIAN", MODA: "MODE.SNGL", "K.ESIMO.MAYOR": "LARGE", "K.ESIMO.MENOR": "SMALL", "JERARQUIA.EQV": "RANK.EQ", JERARQUIA: "RANK.EQ",
  DESVEST: "STDEV.S", "DESVEST.M": "STDEV.S", "DESVEST.P": "STDEV.P", VAR: "VAR.S", PERCENTIL: "PERCENTILE.INC", CUARTIL: "QUARTILE.INC",
  ALEATORIO: "RAND", "ALEATORIO.ENTRE": "RANDBETWEEN",
  CONCATENAR: "CONCATENATE", UNIRCADENAS: "TEXTJOIN", IZQUIERDA: "LEFT", DERECHA: "RIGHT", EXTRAE: "MID", LARGO: "LEN",
  MAYUSC: "UPPER", MINUSC: "LOWER", NOMPROPIO: "PROPER", ESPACIOS: "TRIM", SUSTITUIR: "SUBSTITUTE", REEMPLAZAR: "REPLACE",
  ENCONTRAR: "FIND", HALLAR: "SEARCH", TEXTO: "TEXT", VALOR: "VALUE", REPETIR: "REPT", IGUAL: "EXACT",
  PAGO: "PMT", PAGOINT: "IPMT", PAGOPRIN: "PPMT", VA: "PV", VF: "FV", VNA: "NPV", TIR: "IRR", TASA: "RATE",
  ESBLANCO: "ISBLANK", ESERROR: "ISERROR", ESNOD: "ISNA", ESNUMERO: "ISNUMBER", ESTEXTO: "ISTEXT",
  // Nombres que Excel conserva sin sufijo por compatibilidad.
  STDEV: "STDEV.S", MODE: "MODE.SNGL", RANK: "RANK.EQ", PERCENTILE: "PERCENTILE.INC", QUARTILE: "QUARTILE.INC",
};

export function canonicalFunction(name: string): string {
  const plain = normalizeText(name).toUpperCase();
  return Object.hasOwn(SPANISH, plain) ? SPANISH[plain]! : plain;
}

/** Lo que enseña el botón de ayuda. El ejemplo es literal: se puede escribir tal cual. */
export const FORMULA_HELP: { name: string; example: string; what: string }[] = [
  { name: "SUMA", example: "=SUMA(B1:B10)", what: "Suma un rango." },
  { name: "PROMEDIO", example: "=PROMEDIO(B1:B10)", what: "Promedio de un rango." },
  { name: "CONTAR", example: "=CONTAR(B1:B10)", what: "Cuántas celdas tienen número." },
  { name: "CONTARA", example: "=CONTARA(A1:A10)", what: "Cuántas celdas no están vacías." },
  { name: "MAX y MIN", example: "=MAX(B1:B10)", what: "El valor más alto o el más bajo." },
  { name: "SI", example: '=SI(C1>=B1,"Cumplida","Pendiente")', what: "Un resultado u otro según la condición." },
  { name: "CONTAR.SI", example: '=CONTAR.SI(D1:D50,"Listo")', what: "Cuántas celdas cumplen una condición." },
  { name: "SUMAR.SI", example: '=SUMAR.SI(A1:A50,"Facebook",B1:B50)', what: "Suma solo lo que cumple una condición." },
  { name: "BUSCARV", example: "=BUSCARV(A1,D1:F50,3,FALSO)", what: "Busca un valor en la primera columna y trae otra." },
  { name: "SI.ERROR", example: '=SI.ERROR(B1/C1,"")', what: "Qué mostrar cuando la fórmula falla." },
  { name: "REDONDEAR", example: "=REDONDEAR(B1/C1,2)", what: "Redondea a los decimales que indiques." },
  { name: "HOY", example: "=HOY()+7", what: "La fecha de hoy; se le pueden sumar días." },
  { name: "SIFECHA", example: '=SIFECHA(A1,HOY(),"M")', what: "Días (D), meses (M) o años (Y) entre dos fechas." },
  { name: "PAGO", example: "=PAGO(12%/12,240,-1500000)", what: "Mensualidad de un crédito." },
  { name: "Otra hoja", example: "=SUMA('Hoja 2'!B1:B10)", what: "Usa datos de otra pestaña del mismo archivo." },
];
