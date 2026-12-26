/**
 * Borradores legales para comercializar el CRM en México. Los datos de quien lo
 * ofrece salen de Ajustes → Negocio de la instancia principal; lo que falta queda
 * a la vista entre corchetes. No sustituyen la revisión de un abogado.
 */
export type LegalCompany = { name: string; address: string; email: string; phone: string; rfc: string };
export type LegalSlug = "terminos" | "privacidad" | "tratamiento-de-datos";
export type LegalDocument = { title: string; intro: string; sections: { title: string; paragraphs: string[] }[] };

export const LEGAL_UPDATED = "25 de diciembre de 2026";
export const LEGAL_LINKS: { slug: LegalSlug; label: string }[] = [
  { slug: "terminos", label: "Términos y condiciones" },
  { slug: "privacidad", label: "Aviso de privacidad" },
  { slug: "tratamiento-de-datos", label: "Tratamiento de datos" },
];
export const isLegalSlug = (value: string): value is LegalSlug => LEGAL_LINKS.some((item) => item.slug === value);

/** Con algo entre corchetes no se publica, ni siquiera con la bandera encendida. */
export const legalReady = (company: LegalCompany) =>
  LEGAL_LINKS.every(({ slug }) => !JSON.stringify(legalDocument(slug, company)).includes("[COMPLETAR"));

export function legalDocument(slug: LegalSlug, raw: LegalCompany): LegalDocument {
  const pending = (value: string, label: string) => value.trim() || `[COMPLETAR: ${label}]`;
  const name = pending(raw.name, "nombre o razón social");
  const address = pending(raw.address, "domicilio");
  const email = pending(raw.email, "correo de contacto");
  if (slug === "terminos") return {
    title: "Términos y condiciones de uso",
    intro: `Estos términos regulan el uso del CRM que ofrece ${name}, con domicilio en ${address} (el «Proveedor»), a la empresa o persona que lo contrata (el «Cliente»).`,
    sections: [
      { title: "1. Aceptación", paragraphs: ["El Cliente acepta estos términos al firmar su contrato o al empezar a usar el CRM. Quien acepta por una empresa declara que tiene facultades para hacerlo.", "Si el contrato firmado y estos términos se contradicen, prevalece el contrato."] },
      { title: "2. El servicio", paragraphs: ["El CRM es un programa que se usa por internet para llevar clientes, conversaciones, citas, propiedades, cotizaciones, contratos y tareas. Las funciones disponibles son las del plan contratado.", "El Cliente recibe permiso de uso, no exclusivo ni transferible, mientras su plan esté vigente. No compra el programa ni su código."] },
      { title: "3. Cuentas y accesos", paragraphs: ["El Cliente decide quién de su equipo entra, con qué permisos, y es responsable de lo que se haga con esas cuentas. Debe quitar el acceso a quien deje de trabajar con él y avisar de inmediato si sospecha un uso indebido.", "Cada persona usa su propia cuenta. Las contraseñas no se comparten."] },
      { title: "4. Acceso del Proveedor a la instancia", paragraphs: ["Para dar soporte, corregir fallas o atender una petición del Cliente, el propietario de la plataforma puede entrar a la instancia del Cliente, ver sus datos y corregirlos. Cada entrada queda registrada con fecha y cuenta.", "El Proveedor guarda confidencialidad sobre lo que vea y no usa esos datos para fines propios."] },
      { title: "5. Uso permitido", paragraphs: ["El Cliente no usará el CRM para enviar mensajes no solicitados, engañar, discriminar, violar derechos de otras personas ni infringir la ley. Tampoco intentará entrar a datos de otros clientes, ni copiar, revender o descompilar el servicio sin permiso por escrito.", "El Cliente es responsable de contar con el consentimiento de las personas a quienes escribe y de respetar a quien pide no recibir mensajes."] },
      { title: "6. Servicios de terceros", paragraphs: ["El CRM puede conectarse con WhatsApp, Instagram, Messenger, correo, calendarios, portales inmobiliarios y proveedores de inteligencia artificial. Cada uno tiene sus propias reglas, precios y límites, que el Cliente debe cumplir.", "El Proveedor no responde por cambios, cobros, bloqueos o caídas de esos terceros."] },
      { title: "7. Inteligencia artificial", paragraphs: ["Las respuestas, resúmenes y sugerencias automáticas pueden contener errores. El Cliente debe revisarlas antes de tomar decisiones o comprometerse con precios, disponibilidad, créditos o condiciones legales.", "El Cliente puede apagar la inteligencia artificial en cada canal."] },
      { title: "8. Documentos y contratos generados", paragraphs: ["Los contratos, cotizaciones y fichas se generan con plantillas y con los datos capturados. No son asesoría legal, fiscal ni financiera. El Cliente es responsable de revisarlos antes de firmarlos o entregarlos."] },
      { title: "9. Precio y pago", paragraphs: ["El precio, los impuestos, la forma de pago y las fechas son los de la cotización o contrato aceptado. [COMPLETAR: días de gracia y efectos de la falta de pago]", "Los cambios de precio se avisan con al menos [COMPLETAR: número] días y aplican a partir del siguiente periodo."] },
      { title: "10. Propiedad", paragraphs: ["Los datos que el Cliente captura o recibe en el CRM son del Cliente. El programa, su diseño y su marca son del Proveedor o de quienes le dieron licencia.", "El CRM incluye programas de código abierto que conservan sus propias licencias y avisos de autor."] },
      { title: "11. Disponibilidad y respaldos", paragraphs: ["El Proveedor hace esfuerzos razonables para mantener el servicio disponible y avisa los mantenimientos cuando es posible. No garantiza un servicio sin interrupciones, salvo que el contrato fije un nivel de servicio.", "[COMPLETAR: frecuencia y conservación de los respaldos realmente activos]. El Cliente puede pedir una copia de sus datos."] },
      { title: "12. Responsabilidad", paragraphs: ["En la medida que la ley lo permita, el Proveedor no responde por ganancias perdidas ni daños indirectos, y su responsabilidad total se limita a lo que el Cliente pagó en los últimos [COMPLETAR: número] meses.", "Este límite no aplica a dolo, a negligencia grave ni a los derechos a los que la ley no permite renunciar."] },
      { title: "13. Terminación y salida de datos", paragraphs: ["Cualquiera de las partes puede terminar el servicio según su contrato. El Proveedor puede suspender una cuenta que ponga en riesgo la seguridad o viole estos términos, avisando al Cliente.", "Al terminar, el Cliente tiene [COMPLETAR: número] días para pedir su información. Después se elimina, salvo lo que la ley obligue a conservar."] },
      { title: "14. Cambios a estos términos", paragraphs: ["Los cambios se publican en esta página con su fecha. Si reducen derechos del Cliente, se le avisan antes de que apliquen."] },
      { title: "15. Ley aplicable y contacto", paragraphs: [`Se aplican las leyes de México y los tribunales de [COMPLETAR: ciudad y estado], sin afectar los derechos que la ley reconoce a los consumidores.`, `Dudas o aclaraciones: ${email}${raw.phone.trim() ? `, teléfono ${raw.phone.trim()}` : ""}.`] },
    ],
  };
  if (slug === "privacidad") return {
    title: "Aviso de privacidad integral",
    intro: `${name}, con domicilio en ${address}, es responsable de los datos personales que recaba de quienes contratan, usan o piden información sobre el CRM.`,
    sections: [
      { title: "1. A quién aplica", paragraphs: ["Este aviso cubre los datos de nuestros clientes, de los usuarios de su equipo y de quienes nos contactan.", "Los datos de las personas que cada cliente guarda en su CRM son responsabilidad de ese cliente, que debe tener su propio aviso de privacidad. Nosotros solo los tratamos por su encargo, como explica el documento «Tratamiento de datos»."] },
      { title: "2. Datos que tratamos", paragraphs: ["Identificación y contacto: nombre, correo, teléfono, empresa y puesto.", "Facturación: razón social, RFC, domicilio fiscal y registro de pagos.", "Uso y seguridad: fecha de acceso, dispositivo, dirección de red y acciones registradas.", "No pedimos datos personales sensibles, como los de salud, creencias o preferencia sexual."] },
      { title: "3. Finalidades necesarias", paragraphs: ["Crear y administrar cuentas, prestar el servicio, dar soporte, cobrar y facturar, proteger la plataforma y cumplir obligaciones legales. Sin estos datos no podemos dar el servicio."] },
      { title: "4. Finalidades que requieren tu consentimiento", paragraphs: ["Enviarte novedades, promociones y encuestas.", `Puedes negarte desde ahora o después, escribiendo a ${email}. Negarte no afecta tu servicio.`] },
      { title: "5. Con quién se comparten", paragraphs: ["Nos apoyamos en proveedores que tratan datos por nuestro encargo: alojamiento del sistema, base de datos, correo y, si se activan, mensajería e inteligencia artificial. Algunos pueden operar fuera de México. [COMPLETAR: lista de proveedores vigentes]", "No vendemos datos personales. Solo los comunicamos a otros terceros con tu consentimiento o cuando la ley lo permite u obliga."] },
      { title: "6. Cómo limitar el uso de tus datos", paragraphs: [`Escribe a ${email} para dejar de recibir comunicaciones o pedir que limitemos el uso o la divulgación de tus datos.`] },
      { title: "7. Derechos de acceso, rectificación, cancelación y oposición (ARCO)", paragraphs: [`Puedes pedir conocer tus datos, corregirlos, cancelarlos u oponerte a su uso, y también revocar tu consentimiento. Envía a ${email} tu nombre, un medio para responderte, una identificación o la de tu representante, y qué datos y qué derecho deseas ejercer.`, "Respondemos en un máximo de 20 días y, si procede, lo hacemos efectivo en los 15 días siguientes. Cada plazo puede ampliarse una sola vez por un periodo igual, si se justifica. El trámite es gratuito; solo se cobran, en su caso, copias o envíos.", "Si no estás conforme, puedes acudir a la Secretaría Anticorrupción y Buen Gobierno."] },
      { title: "8. Seguridad y conservación", paragraphs: ["Usamos medidas administrativas, técnicas y físicas para proteger los datos, entre ellas permisos por persona, conexión cifrada y registro de accesos. Ningún sistema es infalible.", "Si una vulneración afecta de forma significativa tus derechos patrimoniales o morales, te lo informaremos de inmediato.", "Conservamos los datos mientras exista la relación y el tiempo que exija la ley."] },
      { title: "9. Cookies y datos en tu dispositivo", paragraphs: ["Usamos cookies necesarias para mantener tu sesión y recordar preferencias, como el tema claro u oscuro. No son para publicidad. Si las bloqueas, no podrás entrar.", "Si está activada la copia para caídas, tu navegador guarda por un tiempo algunas pantallas ya abiertas. Se borra al cerrar sesión."] },
      { title: "10. Cambios a este aviso", paragraphs: ["Los cambios se publican en esta página con su fecha. Si cambian las finalidades, te lo avisaremos por correo o dentro del CRM."] },
    ],
  };
  return {
    title: "Acuerdo de tratamiento de datos",
    intro: `Este acuerdo forma parte de los términos del servicio. El Cliente decide para qué usa los datos de sus contactos y es el responsable; ${name} los trata por su encargo y es el encargado.`,
    sections: [
      { title: "1. Qué datos y para qué", paragraphs: ["Datos de clientes, prospectos, proveedores y asesores que el Cliente captura o recibe: contacto, conversaciones, archivos, citas, operaciones, datos fiscales y de contratos.", "Se tratan solo para prestar, mantener y proteger el CRM, y según las instrucciones del Cliente."] },
      { title: "2. Obligaciones del Cliente", paragraphs: ["Tener su propio aviso de privacidad y ponerlo a disposición de sus contactos.", "Contar con el consentimiento o la base legal para guardar los datos y escribirles.", "No capturar datos sensibles que no necesite.", "Informar a sus contactos si usa respuestas automáticas con inteligencia artificial, cuando corresponda."] },
      { title: "3. Obligaciones del encargado", paragraphs: ["Seguir las instrucciones del Cliente y no usar los datos para fines propios.", "Guardar confidencialidad, también después de terminar el servicio.", "Mantener medidas de seguridad y dar acceso solo a quien lo necesita.", "Mantener separada la información de cada Cliente."] },
      { title: "4. Otros proveedores", paragraphs: ["El Cliente autoriza el uso de proveedores de alojamiento, base de datos y correo, y de los que él mismo active, como mensajería e inteligencia artificial. Cuando la inteligencia artificial está activa, los mensajes necesarios para responder se envían a ese proveedor. [COMPLETAR: lista de proveedores y país]", "Los cambios de proveedores principales se avisan al Cliente."] },
      { title: "5. Entrada de soporte", paragraphs: ["El propietario de la plataforma puede entrar a la instancia para dar soporte o corregir datos. La entrada queda registrada y se rige por la confidencialidad de este acuerdo."] },
      { title: "6. Solicitudes de las personas", paragraphs: ["Si una persona pide al encargado acceder, corregir o borrar sus datos, el encargado lo pasa al Cliente y le ayuda a cumplir dentro de los plazos de la ley. La respuesta corresponde al Cliente."] },
      { title: "7. Vulneraciones de seguridad", paragraphs: ["El encargado avisa al Cliente sin demora cuando confirme una vulneración que afecte sus datos, con lo que sepa: qué pasó, qué datos y qué se está haciendo. El Cliente informa a las personas afectadas."] },
      { title: "8. Fin del servicio", paragraphs: ["Al terminar, el Cliente puede pedir una copia de sus datos durante [COMPLETAR: número] días. Después se eliminan, salvo los que la ley obligue a conservar. Las copias de respaldo se eliminan al cumplir su ciclo."] },
      { title: "9. Comprobación", paragraphs: [`El Cliente puede pedir información razonable sobre las medidas de seguridad escribiendo a ${email}.`] },
    ],
  };
}
