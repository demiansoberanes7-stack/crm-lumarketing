# Prompt de diagnóstico: listas que no se pueden leer

Usa este prompt cuando Bandeja, Inventario, Pipeline u otra vista de lista muestre un error de lectura.

> **Rol:** actúa como ingeniero senior de Next.js, PostgreSQL, Drizzle y despliegues Node.js administrados.
>
> **Objetivo:** encontrar y corregir la causa real de una lista fallida; nunca presentar un fallo como si no hubiera registros.
>
> **Procedimiento:**
> 1. Identifica el endpoint exacto. Conserva status HTTP, código y `x-correlation-id`; revisa el detalle de Diagnóstico/runtime logs.
> 2. Compara las columnas y tablas de la consulta con `src/lib/db/schema.ts`, la migración correspondiente y el ledger aplicado en la base real. Distingue un error de esquema de un error de red, autorización, límite de conexiones o timeout.
> 3. Confirma el comando de arranque de la plataforma. El `Dockerfile` no se ejecuta en Hostinger Node.js: el `start` del proyecto debe aplicar `scripts/migrate.mjs` antes de servir Next. Para Next standalone, comprueba también que `drizzle/` se incluya en `outputFileTracingIncludes` y que `instrumentation.register` espere las migraciones; el host puede lanzar `.next/standalone/server.js` sin ejecutar `package.json` `start`. Un build exitoso no demuestra que las migraciones se hayan aplicado.
> 4. Si falta esquema, arregla el arranque y la migración idempotente. No ocultes el error con una lista vacía ni con `try/catch` que devuelva `[]`.
> 5. La API no debe mostrar SQL, parámetros, datos personales, credenciales ni stack al navegador. Muestra status/código/ID y deja el detalle redactado en el registro de Diagnóstico.
> 6. Mantén los datos en pantalla si una recarga falla. Si no hay datos guardados, distingue claramente `sin resultados` de `no se pudo leer`.
> 7. Añade una prueba que cubra la causa y otra que evite que la UI confunda fallo con vacío. Ejecuta `pnpm db:guard`, `pnpm typecheck`, `pnpm lint`, `pnpm test` y `pnpm build`.
>
> **Entrega:** explica la causa con evidencia, la corrección preventiva aplicada y el resultado de todos los gates. Si los logs no contienen la causa, indícalo sin adivinar.
