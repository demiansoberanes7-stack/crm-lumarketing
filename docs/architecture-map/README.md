# Mapa interactivo de arquitectura — CRM Lumark

Este paquete contiene una auditoría basada en el código de `crm-lumarketing` y observaciones de solo lectura del despliegue Hostinger.

## Archivos

- `arquitectura_sistema.html`: visor interactivo, sin servidor ni dependencias JavaScript externas.
- `architecture.json`: modelo canónico con nodos, conexiones, flujos, los 269 módulos `route.ts`, variables por nombre, dependencias y hallazgos.

## Abrir localmente

1. Abre `arquitectura_sistema.html` en Chrome, Edge, Firefox o Safari.
2. Pulsa **Cargar JSON** y selecciona `architecture.json` de esta misma carpeta.
3. Explora el mapa, selecciona un flujo o componente y utiliza las vistas de la barra lateral.

El navegador carga el JSON mediante el selector de archivos local. No se inicia un servidor y el visor no hace llamadas a la aplicación ni a proveedores externos. Los enlaces de evidencia pueden abrir archivos del repositorio si el navegador permite acceso a la ruta local; de lo contrario, muestran la ruta fuente para localizarla manualmente.

## Controles

- **Buscar:** localiza tecnologías, módulos y rutas API.
- **Categoría / estado / grupo:** filtra nodos; el botón del grupo permite contraer o expandir la capa elegida.
- **Flujo:** atenúa componentes que no participan; **Recorrer flujo** anima las flechas como explicación estática, no como telemetría.
- **Zoom y movimiento:** rueda para acercar/alejar, arrastra el fondo para desplazar y arrastra nodos para recolocarlos. La posición se guarda solo en `localStorage` del navegador.
- **Minimapa:** pulsa o arrastra para navegar.
- **Inspector:** presenta rol, entradas/salidas, conexiones, dependencias y evidencia fuente.
- **Exportar:** descarga SVG, PNG del mapa y JSON del modelo cargado.
- **Tema / pantalla completa / restablecer:** controles de visualización.

## Alcance y procedencia

- Snapshot de código: rama `main`, commit `7a18f17a8009f10ac2324d7b14ab97359950ab5e` (`feat: improve responsive module navigation`), que incluye como antecesores `9206e08f1335a2b7a509db535de8902bc71af9bd` y `03feaa7f087fa1dfbf21e3dd7fa94259e7aa6aa8`.
- Runtime observado: Hostinger Node.js 22, Next standalone; build `01a2757c-1fb9-7224-a533-9bbc1e52b06c`, commit `7a18f17`, `completed`, desplegado el 2026-12-14T17:02:01Z; `/api/health` respondió 200 con versión `1.8.0`, sin campo `commit` y con `metaSignature: false`.
- El ajuste responsive de la UI quedó incluido en el snapshot auditado y desplegado; se verificó en navegador a 390 px y 1440 px con `scripts/e2e-responsive-layout.mjs`.
- Los logs de runtime del despliegue auditado repiten cada minuto el aviso de reglas de automatización no descifrables (sin id de organización en el mapa) y el aviso de `BETTER_AUTH_SECRET` menor a 32 caracteres; ambos están registrados como `runtime_verified` en `architecture.json`.
- El inventario de 269 rutas y 440 handlers es una inspección estática del árbol `src/app/api`. No demuestra que cada ruta sea accesible, esté habilitada por flags o se ejecute en runtime.
- Variables de entorno: `architecture.json` contiene solo nombres y observaciones de presencia; nunca contiene valores. Hostinger devuelve valores enmascarados. La presencia de una clave no prueba que sea válida ni que el proveedor esté disponible.
- Estado de integraciones por organización: muchas credenciales se guardan cifradas en PostgreSQL; su estado no se infiere de que exista el adaptador.
- `docs/diagrama-arquitectura-vercel.md` describe una **arquitectura objetivo**. Vercel, Hono, Clerk, Neon y Stripe aparecen separados como propuestos, no como componentes actuales.
- No se detectó una fuente de métricas de disponibilidad, latencia o actividad en vivo. Los indicadores del dashboard son conteos del modelo/documentación, no uptime ni tráfico.

## Estados del modelo

| Estado | Significado |
|---|---|
| Implementado | Hay código fuente que lo respalda. |
| Verificado en runtime | Observado directamente en despliegue/endpoint durante la auditoría. |
| Configurado; valor no verificado | La variable existe, pero está enmascarada o el servicio no se probó. |
| Parcial / condicional | Requiere flag, credenciales por organización o activación. |
| No cableado al arranque | Hay código/dependencia, pero no se inicia desde el worker principal. |
| Pendiente | El README/roadmap lo declara futuro o incompleto. |
| Propuesto | Solo aparece en arquitectura objetivo documentada. |

## Actualizar la arquitectura

Edita `architecture.json` como fuente canónica. Mantén IDs estables y únicos en `nodes`, `edges` y `flows`; `edges.from/to` deben referir a nodos existentes, y cada `flow.nodes/edges` debe referir a elementos existentes. Actualiza también `meta.sourceCommit`, `deployment` y los conteos cuando cambie el proyecto. Incluye evidencia con ruta/área y separa observación estática, runtime, configuración no verificada y propuesta.

No incluyas `.env`, cookies, valores de tokens, passwords, `DATABASE_URL` ni payloads de clientes en el JSON, HTML, capturas o exports.
