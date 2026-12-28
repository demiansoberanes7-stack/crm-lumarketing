/**
 * Los accesos rápidos salen al abrir el CRM y tapan la pantalla. Un guion que
 * entra directo a Dashboard o Inicio para probar otra cosa los da por vistos.
 */
export const sinAccesosRapidos = (context) => context.addInitScript(() => {
  try { sessionStorage.setItem("crm.quick-start", "1"); } catch { /* página sin almacenamiento */ }
});
