# Decisiones de desarrollo — Fases 8–13

Las decisiones arquitectónicas generales están en [`../architecture/DECISIONS.md`](../architecture/DECISIONS.md). Esta página resume las decisiones operativas tomadas al ejecutar el plan maestro.

## Prompt 37 — modelo de workflows

- Conservar el editor y DTO `AutomationFlow` actual; la validación estricta se aplica a escrituras nuevas y publicación, no al parser de lectura legacy.
- Añadir almacenamiento versionado tenant-scoped; no continuar guardando las nuevas revisiones como arreglo mutable de credenciales.
- Publicar congela una versión y crea otra revisión editable; el ejecutor conserva su comportamiento actual leyendo solo la versión publicada activa.
- No conectar nuevos business events ni añadir pasos de ejecución/retries en esta intervención; esos requisitos pertenecen a los prompts 38 y 40.
- Importar legacy de forma idempotente, preservar `flow.id` y la versión activa observada, y permitir rollback por las versiones conservadas; no borrar filas ni credenciales legacy en la migración.
- Mantener el modelo tipado con subtipos ya declarados, pero no publicar un trigger/condition sin ejecutor vigente; `new_lead` espera al registro del Prompt 38 y `status/stage` a su evaluador. Guardarlo como borrador no activa efectos.
