# Plan: entrar con Google y aprobar accesos

Estado: **solo plan**. No hay nada construido ni publicado. Necesita la autorización del dueño,
en especial por la migración.

## Qué verá cada quien

1. En «Iniciar sesión» aparece **Continuar con Google**, debajo de correo y contraseña, que sigue
   funcionando igual.
2. Si el correo ya pertenece al equipo, entra directo. Si no, elige o escribe el código del
   negocio al que quiere entrar y ve: «Tu solicitud está en espera. El propietario debe aceptarla».
3. Cada negocio ve sus solicitudes en Ajustes → Roles y Permisos → **Solicitudes de acceso**:
   nombre, correo, fecha y los botones **Aceptar** (con el rol, asesor por defecto) y **Rechazar**.
4. Al aceptar, la pantalla de espera entra sola. Al rechazar, lo dice sin dar detalles del negocio.

## Reglas

- Una cuenta en espera no tiene negocio activo: no ve ni una pantalla ni un dato.
- Solo el propietario acepta o rechaza, y elige el rol.
- Un correo nuevo solo puede pedir acceso a un negocio que ya existe; no crea otro.
- Solo se aceptan correos que Google marca como verificados.
- Entrar con Google no une por su cuenta una cuenta con contraseña: la primera vez se pide la
  contraseña, para que nadie tome la cuenta de otro.
- La lista de negocios nunca se muestra: se llega con el enlace o código que da el propietario.
- Máximo 3 solicitudes por persona al día. Vencen a los 14 días.
- Rechazar bloquea nuevas solicitudes de ese correo a ese negocio hasta que el propietario lo quite.
- Aceptar, rechazar y bloquear quedan en el registro.

## Qué se construye

| Parte | Trabajo |
| --- | --- |
| Google | Better Auth ya lo soporta. Variables `AUTH_GOOGLE_CLIENT_ID` y `AUTH_GOOGLE_CLIENT_SECRET`, y bandera `GOOGLE_LOGIN` apagada por defecto |
| Base | Migración que solo agrega una tabla `access_request`: negocio, persona, estado, rol, quién resolvió y fechas. Única por negocio y persona mientras esté en espera |
| Servidor | Pedir, listar, aceptar y rechazar, filtrado por negocio. Aceptar crea la membresía y cierra la solicitud en una sola operación |
| Pantallas | Botón de Google, espera, y tarjeta de solicitudes con contador en Roles y Permisos |
| Aviso | Correo al propietario si hay `AUTH_SMTP_*`; si no, el contador |

## Qué haría el dueño

1. En Google Cloud: «APIs y servicios» → «Credenciales» → «Crear ID de cliente de OAuth» →
   «Aplicación web».
2. URI de redirección: `https://<tu-crm>/api/auth/callback/google`.
3. Pantalla de consentimiento con los permisos `openid`, `email` y `profile`, y publicada «En
   producción».
4. Pegar las dos claves en Hostinger. Nunca en un chat ni en GitHub.

## Etapas y pruebas

1. Migración y servidor, con la bandera apagada. No cambia nada para nadie.
2. Pantallas, probadas en una copia con un Google simulado.
3. Encenderla solo para el negocio principal y probar con dos cuentas reales.
4. Encenderla para todos.

Hay que probar: correo sin verificar, cuenta con contraseña existente, dos toques en Aceptar
a la vez, solicitud vencida, persona rechazada que insiste, administrador o asesor que intenta aceptar, y
que alguien en espera no abra ninguna dirección de la API.

Para apagarla se quita `GOOGLE_LOGIN`. Quien entró con Google conserva su acceso y puede ponerse una
contraseña desde «¿Olvidaste tu contraseña?», así que conviene tener antes el correo de salida.

## Antes de empezar

Tener un respaldo externo verificado, porque la migración cambia la base real. Se prueba primero
solo en el negocio principal.
