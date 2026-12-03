/** Cálculos propios del módulo. No altera `computeProductCost` ni el catálogo. */

export type LineaProyeccionInsumo = {
  id: string;
  materialId: string | null;
  nombre: string;
  unidad: string;
  cantidadPorPieza: number | null;
  precioUnidadCentavos: number | null;
  mermaPorcentaje: number | null;
  existenciaAntes: number | null;
  existenciaMinima: number | null;
};

export type EstadoProyeccion = "ok" | "bajo_minimo" | "insuficiente" | "sin_existencia";

export type LineaProyeccionResultado = LineaProyeccionInsumo & {
  necesarioEstandar: number | null;
  usadoConMerma: number | null;
  existenciaRestante: number | null;
  porcentajeRestante: number | null;
  piezasAdicionales: number | null;
  costoElaboracionCentavos: number | null;
  costoMermaCentavos: number | null;
  estado: EstadoProyeccion;
};

export type ProyeccionInsumos = {
  piezas: number | null;
  lineas: LineaProyeccionResultado[];
  incompletos: string[];
  costoElaboracionCentavos: number | null;
  costoMermaCentavos: number | null;
  insumoLimitante: { id: string; nombre: string; piezas: number } | null;
};

const finite = (value: number | null): value is number => value !== null && Number.isFinite(value);
const roundMoneyCents = (value: number): number => Math.round(value);

/**
 * Proyecta un lote según las reglas del módulo: primero conserva precisión en
 * todas las multiplicaciones y redondea el dinero solo al presentar el total.
 * Las filas incompletas se reportan y se excluyen de las operaciones.
 */
export function proyectarInsumos(
  lines: readonly LineaProyeccionInsumo[],
  piezas: number | null
): ProyeccionInsumos {
  const x = piezas !== null && Number.isInteger(piezas) && piezas >= 0 ? piezas : null;
  const incompletos: string[] = [];
  let costCentsExact = 0;
  let wasteCentsExact = 0;
  const limiting: Array<{ id: string; nombre: string; piezas: number }> = [];
  const consumedByMaterial = new Map<string, number>();

  const result = lines.map<LineaProyeccionResultado>((line) => {
    const complete = finite(line.cantidadPorPieza)
      && line.cantidadPorPieza > 0
      && finite(line.precioUnidadCentavos)
      && line.precioUnidadCentavos >= 0
      && finite(line.mermaPorcentaje)
      && line.mermaPorcentaje >= 0;
    if (!complete) incompletos.push(line.nombre || "Insumo sin nombre");

    if (!complete || x === null) {
      return {
        ...line,
        necesarioEstandar: null,
        usadoConMerma: null,
        existenciaRestante: null,
        porcentajeRestante: null,
        piezasAdicionales: null,
        costoElaboracionCentavos: null,
        costoMermaCentavos: null,
        estado: line.existenciaAntes === null ? "sin_existencia" : "ok",
      };
    }

    const q = line.cantidadPorPieza as number;
    const priceCents = line.precioUnidadCentavos as number;
    const wasteRate = (line.mermaPorcentaje as number) / 100;
    const standard = q * x;
    const withWaste = standard * (1 + wasteRate);
    const materialKey = line.materialId ?? `linea:${line.id}`;
    const before = finite(line.existenciaAntes)
      ? line.existenciaAntes - (consumedByMaterial.get(materialKey) ?? 0)
      : null;
    if (before !== null) consumedByMaterial.set(materialKey, (consumedByMaterial.get(materialKey) ?? 0) + withWaste);
    const remaining = before === null ? null : before - withWaste;
    const remainingPct = before !== null && before > 0 && remaining !== null
      ? (remaining / before) * 100
      : null;
    const perPieceWithWaste = q * (1 + wasteRate);
    const additionalPieces = remaining === null || perPieceWithWaste <= 0
      ? null
      : remaining < 0
        ? 0
        : Math.floor(remaining / perPieceWithWaste);
    const productionCostExact = x * q * priceCents;
    const wasteCostExact = x * q * priceCents * wasteRate;

    costCentsExact += productionCostExact;
    wasteCentsExact += wasteCostExact;

    if (before !== null && perPieceWithWaste > 0) {
      const initialForMaterial = finite(line.existenciaAntes) ? line.existenciaAntes : before;
      limiting.push({ id: line.id, nombre: line.nombre, piezas: Math.max(0, Math.floor(initialForMaterial / perPieceWithWaste)) });
    }

    const estado: EstadoProyeccion = remaining === null
      ? "sin_existencia"
      : remaining < 0
        ? "insuficiente"
        : line.existenciaMinima !== null && remaining < line.existenciaMinima
          ? "bajo_minimo"
          : "ok";

    return {
      ...line,
      existenciaAntes: before,
      necesarioEstandar: standard,
      usadoConMerma: withWaste,
      existenciaRestante: remaining,
      porcentajeRestante: remainingPct,
      piezasAdicionales: additionalPieces,
      costoElaboracionCentavos: roundMoneyCents(productionCostExact),
      costoMermaCentavos: roundMoneyCents(wasteCostExact),
      estado,
    };
  });

  const validLines = lines.filter((line) => finite(line.cantidadPorPieza)
    && line.cantidadPorPieza > 0
    && finite(line.precioUnidadCentavos)
    && line.precioUnidadCentavos >= 0
    && finite(line.mermaPorcentaje)
    && line.mermaPorcentaje >= 0);

  return {
    piezas: x,
    lineas: result,
    incompletos: [...new Set(incompletos)],
    costoElaboracionCentavos: x === null || validLines.length === 0 ? null : roundMoneyCents(costCentsExact),
    costoMermaCentavos: x === null || validLines.length === 0 ? null : roundMoneyCents(wasteCentsExact),
    insumoLimitante: limiting.length
      ? limiting.reduce((min, line) => line.piezas < min.piezas ? line : min)
      : null,
  };
}
