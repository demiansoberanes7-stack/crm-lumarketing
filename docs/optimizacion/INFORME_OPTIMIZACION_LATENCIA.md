# Latencia

## Causa

Con la base al lado, todas las rutas responden en menos de 65 ms. En producción la base es pequeña (101 mensajes, 34 MB) y cada consulta cruza la red: el tiempo se va en **viajes en serie**, no en cálculo. El Dashboard hacía nueve.

## Cambios

- La sesión se leía dos veces por petición de API: `cache()` de React no recuerda nada en rutas de API.
- Dashboard y captación: sin transacción alrededor de una sola consulta (cuatro viajes menos).
- Balance: las tres lecturas en una vuelta, sobre la misma foto de los datos.
- Diagnóstico, conexiones, operaciones y analítica: lecturas independientes en paralelo.
- Zona horaria y datos del negocio en una consulta.
- Registro del celular para avisos: dos sentencias en una vuelta en el caso diario, en vez de una transacción de seis. Los envíos ya eran asíncronos, con cola y reintentos.
- Cachés del Dashboard con tope y sin consultas repetidas simultáneas (`src/lib/ttl-cache.ts`). La clave lleva negocio y persona.

## Medición

Misma máquina, mismos datos de demostración, 20 repeticiones, 30 ms simulados entre app y base. En milisegundos. «Fría»: caché vencido.

| Ruta | p50 fría | p95 fría | p50 repetida |
|---|---|---|---|
| `/api/health` | 140.3 → 147 | 199.1 → 201.8 | 136.1 → 134.7 |
| `/api/dashboard` | 361.5 → 199.4 | 380.6 → 240.7 | 230.3 → 158.8 |
| `/api/dashboard/catalogo` | 217.6 → 139.1 | 266.6 → 201.3 | 205.4 → 139.3 |
| `/api/dashboard/captacion` | 297.6 → 171.1 | 335.3 → 212.1 | 296.2 → 167.9 |
| `/api/settings/diagnostics` | 190.6 → 113 | 235.4 → 160.2 | 182.6 → 123.1 |
| `/api/dashboard/ops` | 283.2 → 153 | 362.4 → 264 | 102.3 → 70.4 |
| `/api/finances/balance` | 322.8 → 200.1 | 420.8 → 356.8 | 322.1 → 200.4 |
| `/api/analytics/dashboard` | 164.1 → 135.2 | 192.8 → 168.7 | 165.2 → 133.6 |
| `POST /api/notifications/push` | 228.3 → 103.9 | 313.6 → 135.1 | 228.9 → 103.4 |

No es una medición de producción. La distancia real entre Hostinger y Supabase no se conoce. `balance` queda en 357 ms de p95 en frío, 7 ms sobre el objetivo de 350.

## Pendiente

- La base está en `us-east-1`. Acercar app y base daría más que cualquier otro cambio.
- Better Auth hace dos viajes por petición (sesión y usuario). Su opción de unirlos es experimental y no se activó.
- Los `ALTER TABLE` que muestran las estadísticas de Supabase son históricos: en cinco minutos de observación no corrió ninguno.
