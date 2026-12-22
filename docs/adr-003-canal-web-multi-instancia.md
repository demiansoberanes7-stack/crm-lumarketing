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
3. **La principal atiende la web.** El clic en una propiedad abre su WhatsApp y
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

## Consecuencias

- Las instancias nuevas publican su inventario en la web sin otro paso. Quien no
  lo quiera debe quitarla en el panel.
- La pausa bloquea el CRM al instante; la web retira las propiedades en su
  siguiente sincronización (5 minutos por defecto).
- Otra lectura entre negocios necesita su propia decisión: esta no la autoriza.
