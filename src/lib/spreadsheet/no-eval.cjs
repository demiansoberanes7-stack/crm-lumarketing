/**
 * Sustituye a `@jspreadsheet/formula` en el paquete del navegador (alias en
 * next.config.ts). Aquel arma y ejecuta código con el texto de las celdas; las
 * fórmulas del módulo las calcula `engine.ts`, así que nunca debe llamarse.
 */
module.exports = function formulaEvaluatorDisabled() {
  return "#ERROR!";
};
