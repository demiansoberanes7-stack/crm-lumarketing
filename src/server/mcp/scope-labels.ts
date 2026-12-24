const LABELS: Record<string, string> = {
  "crm.profile.read": "Tu nombre y correo",
  "crm.contacts.read": "Contactos",
  "crm.pipeline.read": "Embudo de ventas",
  "crm.quotes.read": "Cotizaciones",
  "crm.catalog.read": "Inventario",
  "crm.metrics.read": "Cifras comerciales",
  "crm.conversations.read": "Conversaciones y mensajes",
  "crm.email.read": "Lista de cuentas de correo",
  "crm.settings.read": "Datos del negocio y del equipo",
  "crm.contacts.write": "Crear y cambiar contactos",
  "crm.pipeline.write": "Mover prospectos en el embudo",
  "crm.quotes.write": "Crear y cambiar cotizaciones",
  "crm.catalog.write": "Crear y cambiar inventario",
  "crm.contacts.delete": "Eliminar contactos",
  "crm.quotes.delete": "Eliminar cotizaciones",
  "crm.messages.send": "Enviar mensajes a clientes",
  "crm.quotes.send": "Enviar cotizaciones a clientes",
  "crm.email.send": "Enviar correos",
  "crm.audit.read": "Bitácora de acciones",
};

/** Permiso en palabras de la persona; uno sin traducir se muestra tal cual, nunca se oculta. */
export function scopeLabel(scope: string): string {
  return LABELS[scope] ?? scope;
}
