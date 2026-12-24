# Capacitación ARVEO CRM

Curso para las personas que usan el CRM todos los días. No requiere conocimientos técnicos.

| Material | Dónde | Para qué |
|---|---|---|
| Presentación interactiva | `presentacion-interactiva/index.html` | Se abre con doble clic en computadora o celular. Trae módulos, ejercicios, preguntas, práctica en pantalla, evaluación y avance. Funciona sin internet. |
| PowerPoint | `presentacion-powerpoint/` | Dar el curso en persona. El guion y las respuestas están en las notas. |
| Manual de usuario | `manual-usuario/` | PDF para leer o imprimir y Word para editar. |
| Guía del instructor | `guia-instructor/` | Qué explicar, demostrar y preguntar. |
| Evaluaciones | `evaluaciones/` | Preguntas generales, por módulo y casos, con respuestas. |
| Inventario de módulos | `inventario-modulos/` | Qué hay en el sistema, en qué estado está y quién lo usa. |
| Capturas | `capturas/` | Pantallas reales, tomadas con datos inventados. |

## Cómo actualizarlo

Los textos están en `fuente/modulos.mjs` y `fuente/contenido.mjs`; lo que señala cada captura, en `fuente/pantallas.mjs`. Todos los materiales se construyen de ahí.

```bash
cd docs/capacitacion-arveo-crm/fuente
# Capturas: solo contra una copia local con base de datos propia, nunca contra producción
node --env-file=.env datos.mjs todo logo.png && node --env-file=.env datos.mjs mensajes
node capturar.mjs ../capturas            # o solo algunas: ... pipeline,bandeja
node construir-web.mjs && node probar-web.mjs
node construir-ppt.mjs <apply_theme.js>  # necesita pptxgenjs
node construir-documentos.mjs <soffice.py>  # necesita docx, jszip, LibreOffice y pdftotext
```

El inicio de sesión tiene un límite de intentos: si `capturar.mjs` falla al entrar, espera unos minutos.
