# Guion E2E — Monitoreo y Conexión Web (Multi-Instancia)

> Automatizado: `pnpm test:e2e:global-channel` contra la app viva, con
> `GLOBAL_CHANNEL=on`, `ALLOW_SIGNUP=true` y una BD de pruebas **vacía**.

1. Propietario y administrador de la principal abren
   `/settings/monitoreo-web`. ✅ Miembros y otras instancias reciben 403.
2. Crear una conexión. ✅ Clave y contraseña se ven una vez; la API no las
   vuelve a entregar.
3. Leer el inventario. ✅ Dos instancias, solo publicadas, precio en pesos, sin
   datos del propietario, y el WhatsApp de la principal. Un producto no aparece
   hasta encenderlo. Contraseña incorrecta → 401.
4. Quitar una propiedad y una instancia; agregar una sola propiedad de la
   instancia quitada. ✅ El inventario lo refleja de inmediato. El panel
   del sitio cambia la misma selección, y también contacto, redes y servicios.
5. Enviar una solicitud de propiedad y una asesoría sin correo. ✅ Las dos
   llegan a la principal; la nota dice de qué instancia es la propiedad.
6. Reintentar el mismo envío, repetir teléfono y enviar cuatro a la vez.
   ✅ Un solo cliente.
7. Pausar → 403. Reactivar → 200. Regenerar contraseña → la anterior da 401.
   Revocar → 403 y no se puede reactivar.
8. Sitio estático: la página lee, cuenta toques y manda solicitudes solo desde
   el origen registrado. ✅ Otro origen → 403 sin CORS; un teléfono conocido no
   cambia su ficha.
9. En «Contacto y redes» guardar WhatsApp y redes. ✅ La página los muestra, el
   WhatsApp elegido manda sobre el conectado, un enlace inválido se explica y lo
   vacío conserva el dato del sitio.
10. Sin la bandera: rutas en 404 y la página muestra "no encontrada" (manual).
