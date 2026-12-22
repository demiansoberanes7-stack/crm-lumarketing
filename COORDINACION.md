# Coordinación de diseño y estructura

## Alcance de IA 2 — `feat/diseno`

Trabajo exclusivamente visual: tokens de tema, estilos compartidos, componentes de UI reutilizables y presentación de los módulos existentes. No se modifican rutas, contratos de API, permisos ni lógica de negocio.

## Notas de IA 1 — `feat/estructura`

No se encontraron notas previas en el repositorio. La rama `feat/estructura` tampoco estaba creada al iniciar esta tarea.

## Hecho por IA 2

- Creada la rama `feat/diseno` sin descartar los cambios existentes del árbol de trabajo.
- Sistema visual claro/oscuro unificado con neutros fríos, acento white-label, estados semánticos y paleta de gráficas. Contraste comprobado: todos los pares principales de texto/superficie superan WCAG AA (mínimo 4,97:1).
- Componentes compartidos refinados: botones, campos, badges, tarjetas, tabs, búsqueda, filtros, tablas, modales, drawers, estados vacíos/carga y notificaciones. Se eliminaron colores literales de `Primitives.tsx`.
- Inventario profesionalizado: tarjetas de altura uniforme, imagen principal con miniaturas, proporción fija, placeholder semántico, badges accesibles, características en chips, skeleton con forma de tarjeta y miniatura de tabla con fallback.
- Galería de detalle ampliable a pantalla completa con navegación por teclado, `object-contain`, contador y controles táctiles; se conservaron permisos y handler de eliminación de fotos.
- `npm run typecheck` correcto después de los cambios de inventario.
- Dashboard reorganizado visualmente en tres secciones: indicadores superiores, análisis gráfico y operación. KPI legibles y accionables, gráficas con tokens `--chart-*`, leyendas, tooltip con nombre de serie y estados vacíos.
- `npm run typecheck` correcto después del rediseño del Dashboard.
- Rentas y Balance estilizados con tokens semánticos: ingresos/pagos en verde, egresos/reembolsos/saldos vencidos en rojo, créditos en azul e informativos en ámbar. Se refinaron pestañas, tablas, cajas KPI, formularios, estados vacíos/carga/error y la vista responsive de cuentas por cobrar.
- `npm run typecheck` correcto después de los cambios visuales de Rentas y Balance.
- Pipeline inmobiliario y general estilizados con tokens semánticos: columnas de altura uniforme, encabezados por etapa, tarjetas limpias, estados de carga/vacío/error, controles compartidos y feedback visual de arrastre. El gestor de etapas y el cajón del trato conservan sus contratos y handlers.
- `npm run typecheck` y `git diff --check` correctos después del pulido del Pipeline. No quedan colores literales ni clases no válidas en los seis archivos visuales del tablero.
- Ajustes, navegación y agenda unificados con el sistema visual: tabs accesibles, sidebar con estado activo, formularios ordenados, calendarios con scroll responsive, selección/foco visibles y estados de carga, vacío y error semánticos. Se conservaron endpoints, contratos y handlers.
- `npm run typecheck` y `git diff --check` correctos después de Ajustes, navegación y calendario. El único `bg-white` restante en Ajustes es el fondo deliberado del código QR de WAHA para mantener su legibilidad.
- Pulido transversal completado en Expedientes, Mensajería, Roles, Reportes, Email, Automatizaciones, Difusiones, Proveedores y ajustes de Instagram, Messenger y TikTok. Se unificaron tokens semánticos, controles compartidos, alertas, foco visible, tablas, modales y estados responsive; se conservaron endpoints, handlers, validaciones y valores dinámicos de avatares/progreso.
- Pruebas de marca y favicon actualizadas a la paleta intencional Azul Lumark (`#2563eb`) y al canvas oscuro (`#0f1115`), incluyendo comparación del favicon sin distinguir mayúsculas/minúsculas.
- Verificación final: `npm run typecheck` correcto; `npm run build` correcto; ESLint de `src` con 0 errores y 7 advertencias no bloqueantes de `<img>`; `npm test` correcto (202 archivos, 1917 pruebas); `git diff --check` correcto.
- Revisión de navegador: la estructura accesible del login carga correctamente con marca, formulario y registro cerrado. La captura y la revisión visual autenticada quedaron pendientes porque el panel Browser no está visible y no se proporcionaron credenciales; no se afirma una revisión visual completa.
- No se crearon commits, no se modificaron credenciales/`.env` y no se ejecutaron migraciones ni operaciones destructivas.

## Paleta final

| Token | Claro | Oscuro |
| --- | --- | --- |
| Canvas / tarjeta / sutil | `#f3f6fb` / `#ffffff` / `#f8fafc` | `#0f1115` / `#171a21` / `#1e222b` |
| Texto principal / secundario / terciario | `#0f172a` / `#334155` / `#475569` | `#f8fafc` / `#cbd5e1` / `#94a3b8` |
| Borde / borde fuerte | `#e2e8f0` / `#cbd5e1` | `#2a303b` / `#3a4250` |
| Acento / hover / tint / texto | `#2563eb` / `#1d4ed8` / `#eff6ff` / `#1e40af` | `#60a5fa` / `#93c5fd` / `#172554` / `#bfdbfe` |
| Éxito / advertencia / peligro | `#15803d` / `#b45309` / `#b91c1c` | `#4ade80` / `#fbbf24` / `#f87171` |
| Series de gráficas | `#2563eb`, `#0f766e`, `#b45309`, `#6d28d9`, `#be123c`, `#0e7490` | `#60a5fa`, `#2dd4bf`, `#fbbf24`, `#a78bfa`, `#fb7185`, `#22d3ee` |

## Pendientes para IA 1

- Confirmar la estructura final de Dashboard después de mover Reportes.
- Confirmar nombres y contratos de los componentes reestructurados antes de integrar estilos específicos.
- Mantener separados los commits de estructura y diseño para evitar conflictos.
- Revisar y aplicar de forma controlada la migración `0109_member_suspension.sql`; IA 2 no ejecutó migraciones.
- Limpiar o ignorar el directorio generado `.next-e2e-rbac/` antes de usar `npm run lint` global: actualmente provoca miles de errores de ESLint. La verificación de esta entrega se hizo con `eslint src`.
- El árbol de trabajo mezcla cambios estructurales heredados de IA 1 con cambios visuales de IA 2. No se revirtió ningún cambio; separar ambos alcances al preparar commits.
