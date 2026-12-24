/** Balance de un expediente. Todo en centavos enteros. */
export type ExpedienteBalance = {
  gananciaCents: number | null;
  gastosCents: number;
  /** `null` mientras no se capture la ganancia: restar gastos a nada daría una pérdida falsa. */
  utilidadCents: number | null;
  /** Utilidad sobre ganancia, en porcentaje entero. */
  margen: number | null;
};

export function calcularBalance(gananciaCents: number | null, gastosCents: number): ExpedienteBalance {
  const utilidadCents = gananciaCents === null ? null : gananciaCents - gastosCents;
  return {
    gananciaCents,
    gastosCents,
    utilidadCents,
    margen: utilidadCents !== null && gananciaCents ? Math.round((utilidadCents / gananciaCents) * 100) : null,
  };
}
