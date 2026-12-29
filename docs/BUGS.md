# Bugs y estado

Actualizado el 28 de diciembre de 2026 sobre la versión 1.8.0, con lo unido hasta la propuesta 166.

«Corregido» quiere decir publicado en `main` y probado contra servicios simulados, salvo que
se diga otra cosa. El repositorio es público: aquí no se describen fallos de seguridad
abiertos. Esos se siguen en el manual privado del proyecto.

## Abiertos

### En el código

| Bug o límite | Qué provoca | Gravedad |
| --- | --- | --- |
| En producción sobran tablas y columnas de una versión anterior | Confunde y complica una mudanza | Media |
| Aceptar una oferta no registra el cierre ni cambia la propiedad | Se puede seguir ofreciendo | Media |
| El aviso en vivo solo existe dentro de cada proceso | Con dos procesos a la vez, un mensaje puede no aparecer en un chat abierto hasta recargar. Deducido del código; no se ha visto en pantalla | Media |
| El seguimiento por inactividad revisa 50 contactos por vuelta | Con muchos pendientes, algunos salen tarde o no salen | Media |
| Crear un contacto se hace en varios pasos sueltos | Si uno falla, queda incompleto | Media |
| `pnpm db:generate` falla | Las migraciones se escriben a mano. Ver el [manual](MANUAL.md#crear-una-migración) | Media |
| Una propiedad oculta a mano vuelve a aparecer disponible si pasa de vendida a disponible | Solo ocurre por API, no desde la pantalla | Baja |
| `e2e-selftest` marca que `/settings/ads` no existe, y `e2e-responsive-layout` que el menú móvil no abre | Dos recorridos fallan en `main` sin relación con cambios nuevos | Baja |
| Quien abre la página de inventario desde un anuncio y solo pulsa WhatsApp llega sin campaña | Se sabe al llenar la solicitud, no con ese botón. Ver [trazabilidad](trazabilidad.md) | Baja |
| Tras cargar cientos de contactos de golpe, el Dashboard puede agotar sus 15 s | Dura cerca de un minuto, hasta que la base actualiza sus estadísticas | Baja |
| Código sin uso: paquetes de Temporal y carpeta `postiz-audit` | Peso y mantenimiento de más | Baja |

### Esperan una cuenta o decisión del dueño

| Pendiente | Qué provoca mientras tanto |
| --- | --- |
| Conectar Meta Ads y Google Ads | No hay inversión, costo por cliente ni retorno; las ventas y su origen sí se ven |
| Conectar Google para los respaldos | La copia automática está lista, pero apagada |
| Crear la conexión de la web de propiedades y publicar su propuesta | Sus formularios no llegan al CRM |
| Encender `HEALTH_URL` en GitHub | Nadie recibe aviso si el CRM se cae |
| Volver a guardar las automatizaciones que no se pueden leer | No se ejecutan |

## Sin prueba real

Funcionan con simuladores. Falta usarlos con la cuenta o el aparato de verdad.

- Notas de voz en WhatsApp e Instagram, y grabarlas en Safari de iPhone.
- Teclado real de iPhone en Bandeja, buscador, formularios largos y Hojas.
- Direcciones cortas de Google Maps en Sucursales.
- Contratos propios hechos en Microsoft Word: se probaron con documentos armados para la prueba.
- La respuesta real de osv.dev en el panel de Seguridad.
- La copia para caídas en un iPhone.
- Avisos con el CRM cerrado, en iPhone y Android.
- «Limpiar fotos» en un iPhone y un Android reales.
- Analytics, Search Console y Meta Ads con una cuenta real.
- Conexión desde ChatGPT u otro asistente.
- Envíos de WhatsApp y correo, Mercado Libre y Zoom.
- Recuperación completa de un respaldo.
- Archivos de Hojas abiertos en Microsoft Excel. Se probaron en LibreOffice.

## Corregidos el 28 de diciembre de 2026

| Bug | Propuesta |
| --- | --- |
| Un comentario en una publicación con más de 500 caracteres nunca llegaba a la Bandeja | 173 |
| El menú, la campana y el Dashboard contaban mensajes de canales ocultos en Ajustes | 172 |
| Importar comentarios viejos retrocedía la fecha de la conversación | 172 |
| El aviso «Correo nuevo en el buzón» nunca se disparaba | 175 |
| El Dashboard y Reportes sumaban ofertas cuyo cliente o propiedad ya se había borrado | 166 |
| El costo vigente de un producto tomaba uno vencido | 166 |
| Comercial y Dashboard sumaban costos fuera de su vigencia | 166 |
| Pagar una deuda en dólares se sumaba como pesos | 169 |
| Una cotización copiaba el precio de un producto en dólares como si fuera en pesos | 169 |
| Borrar un crédito borraba los ingresos ya cobrados y dejaba sus documentos | 169 |
| Limpieza de datos borraba pagos sin recalcular su cobro | 169 |
| Un contacto podía quedar con dos oportunidades principales, o sin ninguna al archivar la suya | 169 |

## Corregidos el 26 de diciembre de 2026

| Bug | Propuesta |
| --- | --- |
| En el teléfono, la ventana «Compartir inventario» quedaba oculta | 112 |
| En el teléfono, los botones de abajo de la ficha se salían de su recuadro | 114 |

## Corregidos el 25 de diciembre de 2026

| Bug | Propuesta |
| --- | --- |
| La Bandeja volvía a pedir la lista completa de chats con cada mensaje | 88 |
| La lista de chats se quedaba en «Cargando más chats…» si volvía la conexión a media página | 88 |
| Cambiar de negocio no surtía efecto | 89 |
| Los datos muertos no se podían borrar sin un respaldo externo | 89 |
| El panel de una ficha quitaba el cursor mientras se escribía | 89 |
| En el celular, los botones de la ficha tapaban el campo que se estaba escribiendo | 91 |
| En pantallas táctiles quedaba marcado el último dato tocado | 91 |
| El logo tapaba el título al iniciar sesión | 91 |

## Corregidos del 23 al 24 de diciembre de 2026

### Permisos

| Bug | Propuesta |
| --- | --- |
| El asesor recibía en vivo mensajes de clientes ajenos | 61 |
| El calendario del asesor incluía deudas del negocio y tareas de todos | 61 |
| Un asesor llegaba a datos de administración sin pasar por el menú | 61 |
| La exportación del inventario incluía propiedades de otros asesores | 61 |
| Al repetir un teléfono se mostraba el nombre de un cliente ajeno | 63 |
| Un asistente de IA conectado por un asesor leía todo el negocio | 65 |
| Importar un CSV cambiaba precios y comisiones ajenas | 65 |
| El asesor abría la ficha de una propiedad ajena y borraba segmentos de otros | 65 |
| Cambiar el servidor de correo no pedía la contraseña | 65 |
| Una persona eliminada seguía viendo la pantalla hasta recargar | 75 |
| El menú quedaba con el rol anterior si cambiaba dos veces seguidas | 79 |

### Dinero

| Bug | Propuesta |
| --- | --- |
| Montos mayores a 21.4 millones fallaban | 29 y 61 |
| Una deuda con pago el día 31 se quedaba en el 28 después de febrero | 61 |
| El abono no decía quién pagó | 63 |
| Las deudas vencían con la hora UTC y no con la del negocio | 65 |
| Los montos se escribían sin comas ni decimales | 54 |

### Bandeja y mensajes

| Bug | Propuesta |
| --- | --- |
| Solo cabían 10 conexiones en vivo para todo el negocio | 61 |
| La Bandeja no se reconectaba después de una publicación | 61 |
| En iPhone el chat se veía vacío al tocar el campo de escribir | 68 |
| La lista de chats no respondía con miles de conversaciones | 70 |
| Una consulta lenta detenía otras pantallas | 70 |
| Las notas de voz de Instagram entraban vacías y las de Messenger sin archivo | 72 |

### Propiedades, contactos y trabajo diario

| Bug | Propuesta |
| --- | --- |
| Un asesor recibía «Producto no encontrado» al guardar y perdía las fotos | 58 |
| «Guardar borrador» fallaba en una instalación nueva | 63 |
| La foto y los botones de la web del asesor estaban rotos | 49 |
| La tarea que creaba un asesor sin responsable desaparecía | 61 |
| Los PDF perdían los acentos en su nombre y seguían guardados al borrar el expediente | 61 |
| «Monto» comparaba centavos en lugar de pesos en Segmentos | 61 |
| «Distinto de» y «Archivado = No» hacían lo contrario en Segmentos | 61 |
| Un flujo interrumpido mandaba un texto que nadie configuró | 65 |
| La hoja de cálculo se movía sola en el teléfono | 76 |
| «Agrega nota a Juan» daba de alta a una persona en vez de guardar la nota | 79 |
| Conectar Google Calendar abría una página inexistente | 26 y 60 |

### Publicación

| Bug | Propuesta |
| --- | --- |
| Dos arranques a la vez podían aplicar la misma migración | 66 |
| Regresar a una versión anterior borraba el registro de migraciones nuevas | 66 |
| Nada ensayaba las migraciones en PostgreSQL antes de publicar | 66 |

El historial anterior está en [deuda-tecnica.md](deuda-tecnica.md).

## Cómo reportar un bug

Escribe la pantalla, la hora, qué hiciste, qué esperabas y qué pasó, con una captura. Si salió
un error 500, agrega el valor de `x-correlation-id`. No pongas claves ni datos de clientes en
GitHub.
