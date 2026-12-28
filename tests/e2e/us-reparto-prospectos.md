# Reparto de prospectos (Ajustes › Equipo y permisos › Reparto de prospectos)

Automatizado: `pnpm test:e2e:reparto` contra la app en localhost, con
`ALLOW_SIGNUP=true` y `DATABASE_URL` de la misma base. Los formularios de Meta se
prueban en `pnpm test:e2e:formularios-meta`.

1. Apagado: la propiedad no enseña el botón, la página de atención responde 404 y no
   recibe solicitudes. Un asesor no abre ni cambia el reparto.
2. El asesor llena «Mi perfil profesional» en Mi cuenta: queda donde lo leen volantes y
   web, su WhatsApp es el mismo del enlace del inventario y no publica nada.
3. El dueño enciende el reparto, elige quién participa, quién sale al público y la
   prioridad. Otro negocio no ve nada.
4. Una visita sin cuenta abre una propiedad, pide atención, elige asesor y contesta. Las
   preguntas aparecen según lo contestado y faltantes se avisan en su lugar.
5. El prospecto queda con asesor, respuestas, campaña, propiedad, prioridad, permiso
   para contactarlo e historial. Al asesor le llega el aviso.
6. Reintentar no repite; un teléfono conocido no cambia de datos ni de asesor; un robot
   no registra; teléfono, opción o asesor inválidos se rechazan.
7. Cuatro solicitudes a la vez se reparten parejo. Quien no está disponible o llegó a su
   tope no recibe, y sin nadie libre el prospecto se registra sin asesor.
8. «Repartir ahora» asigna lo pendiente. Lo que nadie atendió a tiempo pasa a otra
   persona; lo atendido y lo asignado a mano se queda.
9. Los segmentos encuentran a la gente por lo que contestó.
