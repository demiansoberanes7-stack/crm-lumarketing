# Google: Analytics, Search Console y Calendar

Cada negocio conecta su propia cuenta de Google desde Ajustes → Conexiones → Google. Lo normal es
el botón «Conectar». Analytics también acepta el archivo JSON de una cuenta de servicio.

## Cómo funciona

- **Una sola aplicación** de Google para todo el sistema (`google_app_config`, secreto cifrado). La
  registra una vez quien lo opera. Compartir la aplicación no comparte cuentas ni datos.
- **Permiso por servicio.** Se pide solo lo del servicio que se conecta. Al agregar otro con la misma
  cuenta se conserva lo anterior. Todo es de lectura.
- **Ida y vuelta segura.** Código con PKCE S256 y un `state` que vence en 10 minutos, sirve una vez y
  solo a la persona y al negocio que lo iniciaron. La cuenta sale del comprobante que firma Google,
  nunca del navegador.
- **Claves** en `google_connection`, con AES-256-GCM. El negocio y la conexión van dentro de lo cifrado:
  una clave copiada a otro negocio no sirve.
- **Renovación** con la fila tomada en la base, así varios procesos piden una sola. Si Google retira
  el permiso, la conexión queda en «Reconectar» y se deja de intentar.
- **Qué ver** se elige de la lista que da Google y se vuelve a comprobar al guardar.

Calendar conserva su conexión aparte (`google_credentials`) porque hay uno del negocio y uno por
persona. Usa la misma aplicación. Quien conecte de nuevo podrá elegir el calendario por su nombre.

| Parte | Dónde |
| --- | --- |
| Registro de servicios, permisos y errores | `src/lib/google-services.ts` |
| Permiso, cuentas y renovación | `src/server/google/oauth.ts`, `connections.ts` |
| Llamadas a Google | `src/server/google/api.ts`, `services.ts` |
| Pantalla | `src/components/settings/google-services.tsx` |

Para agregar un servicio: se registra en `google-services.ts`, se activa su API en Google Cloud y se
escribe cómo listar y leer sus recursos. La autorización no cambia.

## Preparar Google Cloud (una vez)

1. En [console.cloud.google.com](https://console.cloud.google.com), crea o elige el proyecto del CRM.
2. En «APIs y servicios» → «Biblioteca», activa solo: **Google Analytics Data API**, **Google Analytics
   Admin API**, **Google Search Console API** y **Google Calendar API**.
3. En «Google Auth Platform» → «Marca»: nombre, correo de soporte y dominio.
4. En «Acceso a los datos», agrega `analytics.readonly`, `webmasters.readonly`, `calendar.events` y
   `calendar.calendarlist.readonly`.
5. En «Público», elige «Externo» y publica. En modo de prueba solo entran los correos que agregues y
   Google corta el permiso a los 7 días. Publicada sin verificar, Google muestra un aviso y limita
   cuántas personas pueden conectarse; para muchos clientes hay que pedir la verificación.
6. En «Clientes», crea uno de tipo «Aplicación web». La URI de redirección es la que muestra el CRM:
   `https://<tu-crm>/api/settings/google/oauth/callback`. Debe ser idéntica.
7. Pega el ID y el secreto en Ajustes → Conexiones → Google. Si ya conectaste Calendar así, es la
   misma aplicación: solo faltan los pasos 2 y 4.

Para un entorno de pruebas usa otro proyecto y otro cliente.

## Si algo falla

| Qué pasa | Qué hacer |
| --- | --- |
| `redirect_uri_mismatch` | Copia otra vez la URI del CRM, exacta, y espera unos minutos |
| `access_denied` | La persona canceló, o la app está en prueba y su correo no está agregado |
| «Vuelve a conectar» (`invalid_grant`) | Cambió la contraseña, quitó el permiso o la app sigue en prueba |
| «Falta un permiso» | Conecta de nuevo y deja marcadas las casillas |
| «No tiene acceso a este recurso» | Pide acceso a la propiedad en Analytics o Search Console. Conectar no lo da |
| «Falta activar esta función» | Activa la API del paso 2 |
| «Límite de consultas» | Espera; se recupera solo |
| La empresa bloquea aplicaciones externas | Pide a su administrador que autorice el ID de cliente. No desactives políticas |

`pnpm doctor:google` revisa todo sin cambiar nada ni mostrar claves; con `--red` pregunta a Google.

## Analytics con archivo JSON

No necesita la aplicación de Google registrada ni la verificación.

1. En Google Cloud, activa **Google Analytics Data API** y **Google Analytics Admin API** en el proyecto
   de la cuenta de servicio. Sin la segunda no hay lista, pero se puede escribir el número de la propiedad.
2. En Cuentas de servicio → Claves → Agregar clave → JSON, descarga el archivo.
3. En Analytics → Administrar → Gestión de accesos a la propiedad, agrega el correo de esa cuenta como **Lector**.
4. En Ajustes → Conexiones → Google → Google Analytics, toca «Usar un archivo JSON», cárgalo y elige la propiedad.

El archivo se comprueba con Google antes de guardarse, queda cifrado en `google_connection` (con
`client_id = service_account`) y no se vuelve a mostrar. Al desconectar o cambiar a una cuenta se borra.
Cuenta y archivo no se combinan: hay uno a la vez y, si falla, se dice por qué. El JSON guardado antes en
Marketing sigue funcionando mientras no se conecte nada aquí. Código: `src/server/google/service-account.ts`.

## Regresar

Las migraciones 0175 solo agregan. Al volver a una versión anterior, Calendar y el JSON siguen igual.

## Qué se lee de Analytics

Visitas, usuarios, canales, páginas de entrada, campañas, eventos y ciudades del período.
Si Google no entrega una parte, el Dashboard dice cuál. Sin los totales se muestra el error,
no un cero. La medición de la página de inventario está en [trazabilidad.md](trazabilidad.md).

## Resultados de vuelta a Google Ads

Dos tarjetas aparte, apagadas hasta conectarlas y elegir una conversión de tipo «Importar desde clics»:
«Ventas» y «Prospectos calificados». Al llegar la oportunidad a esa etapa se anota en
`google_conversion`; una hora después, si sigue siendo cierto, se manda por Data Manager API el
identificador del clic, la fecha y el monto (lo que se va a cobrar por el cierre). Ningún dato personal.
Hasta 5 intentos. Después se pregunta a Google si la contó. Solo salen contactos con un clic de Google
de los últimos 90 días. Falta activar «Data Manager API» en el proyecto de Google Cloud.

## Pendiente

- Probarlo con una cuenta real de Google.
- Rotar `ENCRYPTION_KEY`: el formato guarda versión (`v1`), pero no hay proceso para cambiarla.
- Drive, Sheets y Gmail no se piden porque no se usan aquí.
