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
- **Video:** uno por publicación, en lugar de las fotos. MP4 o MOV, hasta 100 MB y de 3 segundos a 15 minutos. El
  CRM pasa su índice al principio, como exige Instagram, sin recomprimirlo. Sale como video en Facebook y como
  Reel en Instagram. Programado, lo manda el CRM a su hora en las dos redes.
- **Texto por red:** «Escribir otro texto para Instagram». Vacío, sale el mismo en las dos.
- Fotos: hasta 10, copiadas en JPEG a `MEDIA_DIR/{negocio}/social` con nombre al azar y públicas, porque Meta
  las descarga. Se borran con la publicación; las subidas sin usar, a las 24 horas.

## Reutilizar, plantillas y resultados

- **Usar de nuevo** copia texto, fotos y redes en un borrador aparte. Si la propiedad ya no se ofrece, queda
  libre y sin su enlace. Sirve también para mandar otro texto a otra red.
- **Plantillas:** Ajustes → Marketing → Plantillas de publicación. Los datos van entre llaves (`{precio}`) y son
  solo los públicos; el renglón cuyo dato falta se quita. Se guardan en `integration` (`social_templates`).
- **Origen:** el enlace a la página propia sale en Facebook con `utm_source=facebook`, así quien deja sus datos
  aparece en Captación como llegado de Facebook.
- **Dashboard:** Captación muestra cuántas salieron en cada red, las programadas y las que tienen error. No hay
  alcance ni reacciones: eso requiere las estadísticas de Meta, que no están conectadas.

## Permisos

Un asesor prepara borradores con lo suyo. Administración publica, programa y cancela. Conectar es del propietario.
El texto propuesto sale de la ficha pública: nunca lleva propietario, comisión ni calle.

## Código

`src/lib/social-posts.ts` (reglas) · `src/server/social/`: `service` (guardar, cancelar, reintentar), `publish`
(envío y reintentos), `graph` (Meta), `media` (fotos), `video` (video, con `src/lib/video-file.ts`), `worker` (cada 20 s). Tabla `social_post` (0190; 0191 agrega `instagram_body` y `video`).
Aviso `post.failed`. Prueba: `pnpm test:e2e:ads` con `META_GRAPH_BASE_URL=http://127.0.0.1:4010`.
