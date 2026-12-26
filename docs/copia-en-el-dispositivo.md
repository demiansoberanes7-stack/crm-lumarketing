# Copia en el dispositivo: seguir viendo el CRM durante una caída

Si el servidor se satura o se cae, cada persona sigue viendo las pantallas y
listas que ya había abierto en ese navegador. Los primeros 15 minutos no se
anuncia nada; después aparece una línea que dice desde qué hora se ven datos
guardados. La copia sirve hasta 12 horas.

## Qué pasa con cada cosa

| Durante la caída | Resultado |
|---|---|
| Abrir una pantalla ya visitada | Sale la copia, con los datos de la última vez |
| Abrir una pantalla nunca visitada, o Ajustes | Una página explica que no está guardada y reintenta sola |
| Guardar o enviar algo capturado (contacto, mensaje, cita, pago, foto, nota de voz…) | Dice que **no se guardó** y lo aparta en «Sin guardar» |
| Borrar, cambiar ajustes, lanzar una campaña | Dice que no se hizo; no se aparta |
| Entrar, salir o llegar mensajes nuevos | Necesita el servidor. Al volver, la Bandeja se pone al día |

**«Sin guardar»** es una lista en la parte de arriba. Nada se envía solo: cuando
el CRM vuelve, la persona toca «Enviar ahora» o «Descartar» en cada renglón. Es a
propósito, porque reenviar por su cuenta podría duplicar un mensaje o un cobro.
Si la caída ocurrió a medio guardar, el renglón avisa que quizá sí alcanzó a
guardarse. Si la persona vuelve a guardar lo mismo desde el formulario, el
renglón se quita. Se conserva 7 días en ese navegador (hasta 25 MB por archivo).

## Cómo decide que está caído

`public/sw.js` se pone entre la app y la red. Mientras el servidor contesta, todo
sale de la red. Si una petición falla, o tarda más de 4 s (20 s al guardar),
pregunta a `/api/health`: solo si tampoco contesta en 4 s da el CRM por caído. Así
una consulta lenta no enseña datos viejos. Mientras dura, pregunta cada 15 a 20 s
y no manda más peticiones de lectura que ya tenga en copia, lo que también alivia
al servidor saturado.

## Privacidad

- La copia queda en el navegador, sin cifrar, como cualquier dato de un sitio.
- Se borra al cerrar sesión, cuando el servidor rechaza la sesión y cuando entra
  otra cuenta. Al cerrar sesión también se borra «Sin guardar», con aviso previo.
- Nunca se copian Ajustes, claves, integraciones ni respaldos (`PRIVATE_READ`), ni
  respuestas marcadas `no-store`.
- Si a alguien le quitan el acceso **durante** una caída, conserva su copia hasta
  que el servidor vuelva y la rechace, o hasta 12 horas.

## Límites conocidos

- La primera visita después de publicar necesita unos segundos con el servidor
  sano para crear la copia.
- Fotos y documentos dependen de la caché normal del navegador (24 h).
- En navegación privada, o sin espacio, el CRM funciona igual pero sin copia.
- Cada pantalla abierta desde el menú se pide completa una vez cada 30 minutos.

## Para quien programa

- Pantalla nueva en `src/app/(app)/`: agrégala a `APP_PAGES` en `public/sw.js`
  (una prueba unitaria lo exige).
- Ruta nueva que guarda algo capturado: agrégala a `SAVEABLE`. Ruta que devuelve
  claves: responde `no-store` o agrégala a `PRIVATE_READ`.
- Playwright no intercepta con `route()` lo que pasa por `sw.js`: esos recorridos
  abren el contexto con `serviceWorkers: "block"`.
- `next dev` no la enciende. Se prueba sobre `next build` + `next start` con
  `pnpm test:e2e:caida`.
- Viene apagada. `DEVICE_CACHE=on` la enciende; al quitarla se retira y se borran
  las copias en la siguiente visita. Al visitar otra instancia tampoco se guarda.
