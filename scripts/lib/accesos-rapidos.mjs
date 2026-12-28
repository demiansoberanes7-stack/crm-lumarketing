/**
 * Al abrir el CRM salen los accesos rápidos o, si hay citas y tareas vencidas,
 * la ventana que pregunta en qué terminaron. Tapan la pantalla: un guion que
 * prueba otra cosa las da por vistas. La ventana la prueba e2e-seguimiento.
 */
export const sinAccesosRapidos = async (context) => {
  await context.route("**/api/seguimiento", (route) => route.fulfill({ json: { items: [], total: 0, today: "2000-01-01" } }));
  await context.addInitScript(() => {
    try { sessionStorage.setItem("crm.quick-start", "1"); } catch { /* página sin almacenamiento */ }
  });
};
