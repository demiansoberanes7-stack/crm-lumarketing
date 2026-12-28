# Reparto de prospectos y perfil del asesor

Asigna solo a quien llega de un anuncio, de la página del inventario o de un chat. Se
configura en **Ajustes → Equipo y permisos → Reparto de prospectos**. Nace apagado, no
necesita variables de entorno ni tablas nuevas.

## Encenderlo

1. Cada asesor llena **Ajustes → Mi cuenta → Mi perfil profesional**.
2. Administración marca quién participa, su tope de prospectos abiertos, sus zonas y sus
   especialidades, y enciende el reparto.
3. Lo que ya estaba sin asesor se asigna con **Repartir ahora** (hasta 100 por vez).

## Cómo se elige

Solo cuentan las personas que participan, están disponibles y no llegaron a su tope. Si
alguna atiende la zona o el tipo que busca el prospecto, se elige entre ellas.

- **Por turnos**: a quien lleva más tiempo sin recibir.
- **Por desempeño**: a quien tiene más puntos. Cada medida va de 0 a 1 y se promedia con
  los pesos del negocio. Sin datos vale la mitad, para no castigar a los nuevos.

| Medida | De dónde sale |
|---|---|
| Carga | Prospectos abiertos, contra su tope o contra quien tiene más |
| Seguimiento | % de sus abiertos con actividad en 7 días |
| Rapidez | Mediana entre recibir y la primera atención; 24 h o más vale 0 |
| Atendidos | % de lo recibido en 90 días con alguna atención |
| Conversión | % de lo recibido en 90 días que cerró |
| Operaciones | Cierres en 90 días contra quien más cerró |
| Tareas | % terminado de lo que vencía en 90 días |
| Uso útil | % de días de atención de las últimas dos semanas con al menos una acción guardada |

**Atención** es un mensaje escrito por una persona, una nota, una cita o un cambio de
etapa. La IA, los flujos automáticos y los envíos masivos no cuentan. El CRM no guarda
quién escribió cada mensaje: se le cuenta al asesor de ese contacto.

El tiempo conectado no se mide. El uso es una medida más y su peso puede ser 0.

## Sin atención a tiempo

Opcional. Pasado el plazo, contado solo en horario abierto, el prospecto pasa a otra
persona, máximo dos veces y nunca de vuelta. Solo se mueve lo que asignó el sistema o
eligió el cliente en los últimos 14 días; lo asignado a mano o por el enlace de un asesor
se queda. Cada cambio queda en **Últimas asignaciones** con su motivo.

## Botón en las propiedades

Con la [página del inventario](../tests/e2e/us-inventario-landing.md) encendida, cada
propiedad muestra «¿Quieres ser atendido por un asesor?». La persona elige a alguien, o a
quien esté disponible, y contesta las preguntas que el negocio activó.

- Se asigna a quien eligió; si no, al asesor del enlace (`?a=`); si no, al reparto.
- Administración decide quién sale y qué datos se ven. Nada sale por defecto.
- Un teléfono conocido no se duplica ni cambia de asesor ni de datos: suma la nota,
  reabre su oportunidad y le avisa a su asesor.
- `utm_campaign` y `utm_source` de la dirección se guardan como campaña y origen.
- Queda registrado el permiso para contactarlo sobre su solicitud. No es permiso de
  marketing.

## Perfil: una sola captura

Nombre, puesto, foto, teléfono, WhatsApp, correo y descripción viven en `advisor_portal`,
que ya leían los volantes y la página web del asesor. Zonas, especialidades, horario y
disponibilidad viven en la configuración del reparto. El WhatsApp se copia al enlace del
inventario (`landing_advisor`) y de regreso. Un material ya generado no cambia; el
siguiente sale con los datos nuevos.

## Captación en el Dashboard

Cuenta a quienes entraron en el período y hasta dónde han llegado hoy, por canal, campaña
y asesor, con filtros de inmueble y segmento guardado.

- **Calificado**: llegó a una etapa calificada o posterior, aunque después se perdiera.
- **Con seguimiento**: una persona le escribió, anotó, movió su etapa o le agendó. La IA,
  los flujos y los envíos masivos no cuentan.
- **Costo por prospecto**: inversión que reporta Meta Ads entre los prospectos del CRM,
  solo si la campaña se llama igual en ambos. Si no, dice «Sin datos». Con filtro de
  canal, inmueble, segmento o asesor no se calcula, porque la inversión es de toda la campaña.
- **Inmueble**: el que quedó en la ficha al pedir atención desde su página.

Código: `src/lib/acquisition-report.ts`, `src/server/dashboard/acquisition.ts` y
`/api/dashboard/captacion`. Recorrido: `pnpm test:e2e:captacion`.

## Para quien programa

- Reglas puras y probadas: `src/lib/lead-distribution.ts` y `src/lib/lead-questions.ts`.
- `distributeContact(org, contacto, origen)` se llama después de guardar el contacto y su
  ficha. Nunca lanza. Ya lo usan `meta-leads/sync`, `global-channel/leads`,
  `inbox/ingest` y `catalog/attention-request`.
- La configuración está en `organization.metadata.leadDistribution`; una ilegible se
  comporta como apagada. Un candado por negocio evita que dos prospectos simultáneos
  caigan en la misma persona, y solo se escribe si el contacto sigue sin asesor.
- La vuelta de reasignación corre cada 2 minutos (`server/distribution/worker.ts`).
- Los contactos del Laboratorio y las pruebas de Meta no se reparten.
