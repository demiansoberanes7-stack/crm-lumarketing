# ADS: publicaciones en Facebook e Instagram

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

## Permisos

Un asesor prepara borradores con lo suyo. Administración publica, programa y cancela. Conectar es del propietario.
El texto propuesto sale de la ficha pública: nunca lleva propietario, comisión ni calle.

## Código

`src/lib/social-posts.ts` (reglas) · `src/server/social/`: `service` (guardar, cancelar, reintentar), `publish`
(envío y reintentos), `graph` (Meta), `media` (fotos), `worker` (cada 20 s). Tabla `social_post` (0190).
Aviso `post.failed`. Prueba: `pnpm test:e2e:ads` con `META_GRAPH_BASE_URL=http://127.0.0.1:4010`.
