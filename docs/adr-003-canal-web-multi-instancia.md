# ADR-003 — Un canal web puede leer lo publicado de todas las instancias

**Estado**: aceptado · **Fecha**: 2026-12-22

## Contexto

Todas las instancias viven en una sola base y toda query va acotada por
`scoped()`. El propietario pidió que un sitio web muestre las propiedades
publicadas de todas, con un panel exclusivo de la instancia principal. Eso cruza
negocios a propósito, y una excepción sin límites escritos acaba copiándose.

## Decisión

1. **Módulo apagado por defecto** tras `GLOBAL_CHANNEL` (patrón de ADR-001):
   rutas en 404, sin rastro en la UI y migración aplicada siempre.
2. **Una sola lectura cruzada**, en `src/server/global-channel/inventory.ts`.
   Entrega el inventario publicado y asesores con portal activo, con una lista
   cerrada de campos. Propietario, costos y notas internas no salen.
3. **La principal atiende la web.** El clic en una propiedad abre su WhatsApp (o el elegido en «Contacto y redes») y
   los formularios crean al cliente en ella. La nota dice de qué instancia es la
   propiedad. No hay escrituras en otras instancias.
4. **Quién administra**: propietario o administrador con la instancia principal
   activa (la más antigua). Los demás reciben 403.
5. **Credenciales**: clave `lmk_global_…` guardada como SHA-256 (es aleatoria de
   192 bits) y contraseña con scrypt. Se muestran una vez.
6. **Selección**: los inmuebles entran por defecto, incluidos los de instancias
   nuevas. Los productos se encienden uno por uno. La regla de un artículo manda
   sobre la de su instancia. Se edita en el CRM o en el sitio, con las
   credenciales del canal, y solo afecta a ese canal.
7. **Revocar es definitivo**; pausar es reversible.
8. **El sitio puede ser estático** (GitHub Pages). `/api/lumark-connect/v1/site`
   atiende al navegador con CORS solo para el origen registrado. La página no
   lleva credenciales: lee lo publicado, manda solicitudes y cuenta toques. El
   panel del sitio (`/site/admin`) sí exige clave y contraseña, que escribe el
   administrador. `Origin` se puede falsificar fuera de un navegador, así que
   esa superficie solo entrega lo que ya es público.
9. **Contacto, redes y servicios del sitio** viven en `global_channel.settings`.
   Se editan en Ajustes › Conexiones › Monitoreo web › «Contacto y redes» o en el
   panel del sitio. El WhatsApp escrito ahí manda sobre el conectado en la
   instancia principal, también en las propiedades. Un dato vacío no se guarda y
   el sitio conserva el suyo.
   Una solicitud pública nunca cambia la ficha de un cliente existente: queda
   como nota.

## Consecuencias

- Las instancias nuevas publican su inventario en la web sin otro paso. Quien no
  lo quiera debe quitarla en el panel.
- La pausa y los cambios de selección se ven en la siguiente visita a la web.
  Un cambio en el catálogo tarda hasta 30 segundos.
- Si el CRM no responde, la web no muestra propiedades y ofrece WhatsApp.
- Cada origen admite una sola conexión vigente. Con y sin «www.» es el mismo sitio.
- Si el sitio cambia de dominio, «Cambiar dirección» en Monitoreo web mueve la conexión sin crear otra.
- Otra lectura entre negocios necesita su propia decisión: esta no la autoriza.
