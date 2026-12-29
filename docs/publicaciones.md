# ADS: publicaciones, reels, historias y anuncios

Pantalla `/publicaciones` («ADS» en el menú). La dirección no lleva «ads» porque los bloqueadores de
anuncios cortan esas rutas. Apagada por defecto: se enciende con `ads` en `FUNCIONES_NUEVAS`.

## Conectar

1. La clave de Meta es la de la tarjeta de Meta Ads (Ajustes → Marketing). Permisos: `pages_show_list`,
   `pages_read_engagement`, `pages_manage_posts` y, para Instagram, `instagram_basic` e `instagram_content_publish`.
2. En ADS, el propietario toca «Conectar página» y elige. El Instagram debe ser profesional y estar ligado a la página.
3. La app de Meta debe estar en modo «Activo»: en desarrollo, lo publicado solo lo ven quienes tienen un rol en ella.

## Cómo sale cada una

- **Facebook programada:** la guarda Meta y sale aunque el CRM esté apagado. Después el CRM confirma que salió.
- **Instagram programada:** Instagram no programa por API, así que la manda el CRM a su hora. Si estuvo
  detenido más de 60 minutos no la publica sola: queda con error, avisa y se puede reintentar.
- Se programa entre 10 minutos y 30 días. Cambiar o cancelar una programada la borra antes en Facebook; si
  Meta no lo confirma, sigue programada y se dice.
- **Sin duplicados:** cada publicación se toma una sola vez. Si Meta no contesta al crearla en Facebook, no se
  repite: se pide revisar la página. En Instagram se le pregunta si ya salió antes de repetir.
- Fotos: hasta 10, copiadas en JPEG a `MEDIA_DIR/{negocio}/social` con nombre al azar y públicas, porque Meta
  las descarga. Se borran con la publicación; las subidas sin usar, a las 24 horas.

## Reels e historias

- **Reel:** un video vertical MP4 o MOV de 3 a 90 segundos, mínimo 540 de ancho y hasta 100 MB, con texto.
- **Historia:** una foto o un video de hasta 60 segundos, sin texto (Meta no lo admite). La foto se acomoda a 9:16
  sin cortarla. En Instagram, historias por API solo en cuentas de empresa.
- Las programadas las manda el CRM a su hora, también en Facebook. Si se corta la red al publicar un video, se le
  pregunta a Meta si salió antes de repetir.
- El teléfono revisa duración, tamaño y orientación antes de subir. El servidor mira la firma del archivo y lo guarda
  por partes en `MEDIA_DIR/{negocio}/social`; se borra con la publicación.

## Anuncios de paga

La pestaña «Anuncios de paga» (administración) enseña gasto y resultados por campaña de Meta Ads. Es de solo lectura:
crear campañas y poner dinero se hace en el administrador de anuncios de Meta.

## Permisos

Un asesor prepara borradores con lo suyo. Administración publica, programa y cancela. Conectar es del propietario.
El texto propuesto sale de la ficha pública: nunca lleva propietario, comisión ni calle.

## Código

`src/lib/social-posts.ts` (reglas) · `src/server/social/`: `service` (guardar, cancelar, reintentar), `publish`
(envío y reintentos), `graph` (Meta), `media` (fotos), `worker` (cada 20 s). Tabla `social_post` (0190; `kind` y `video` en 0192).
Aviso `post.failed`. Prueba: `pnpm test:e2e:ads` con `META_GRAPH_BASE_URL=http://127.0.0.1:4010`.
