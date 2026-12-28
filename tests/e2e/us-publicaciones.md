# ADS: publicar y programar en Facebook e Instagram

Automatizado en `scripts/e2e-publicaciones.mjs`, con un Graph de mentira en el puerto 4010.

1. Sin clave de Meta, la pantalla manda a guardarla. Con clave, el propietario elige página e Instagram.
2. Crear publicación → una propiedad → propone texto, enlace y fotos sin datos internos → programar.
3. Facebook la recibe programada con sus fotos; Instagram espera. A la hora, quedan publicadas con su enlace.
4. Publicar ahora, dos veces la misma petición: sale una sola.
5. Meta se corta, está ocupado, niega el permiso o la clave venció: se explica, no se duplica y se puede reintentar.
6. Cambiar y cancelar una programada; Meta no confirma la cancelación; alguien la borró en Facebook; el CRM estuvo apagado.
7. Un asesor solo prepara borradores. Otra empresa no ve nada ni usa sus fotos.
8. Celular: sin desbordes y diciendo qué falta en cada paso.
