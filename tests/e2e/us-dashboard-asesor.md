# Guion E2E — Dashboard por asesor

> Automatizado en `scripts/e2e-dashboard-asesor.mjs` (`pnpm test:e2e:dashboard`)
> contra la app local con `ALLOW_SIGNUP=true` y `AGENDA=on`.

1. **Asesor**: recibe solo sus prospectos, conversaciones, citas, tareas e
   ingresos de sus clientes. Pedir los de otro (`?asesor=`) responde 403; los
   gastos, anuncios y errores del negocio no llegan a su navegador.
2. **Administración**: ve la suma de todos y el comparativo; el filtro por
   asesor entrega exactamente los números que ve ese asesor.
3. **Gráficas**: cada etapa del pipeline es una montaña con color propio, en
   escritorio y celular, sin desborde lateral. Tocar una etapa la deja sola.
4. **Camino infeliz**: si la consulta falla, se muestra «Reintentar».
