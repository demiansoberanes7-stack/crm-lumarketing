# Buscador de contactos en los formularios

`pnpm test:e2e:buscador` lo conduce en computadora y celular contra la app real
(localhost, `ALLOW_SIGNUP=true`, `AGENDA` encendida y base limpia).

1. **Agregar venta**: al escribir un nombre se despliegan solo los relacionados,
   sin importar acentos ni el orden de las palabras; también busca por teléfono.
   Cada uno dice si es cliente o prospecto.
2. Agregar a alguien sin salir del formulario: queda elegido y se crea una sola
   oportunidad en el Pipeline.
3. **Créditos, pagos, cuentas por cobrar, gastos, tareas, proyectos y citas**:
   se puede elegir o agregar un cliente, prospecto o proveedor.
4. Ofertas, cotizaciones y contratos usan el mismo buscador. En contratos,
   elegir al cliente sigue llenando sus datos.
5. Permisos: una asesora solo encuentra y liga a sus propios contactos, y no da
   de alta proveedores. Un registro nunca queda con contacto y proveedor a la vez.
6. Camino infeliz: falta el teléfono, teléfono repetido (ofrece a quien ya
   existe), red caída (no se pierde lo escrito) y nombre escrito sin elegir.
7. Borrar un proveedor conserva sus créditos con su nombre.
8. Celular: sin desbordamiento, sin zoom de Safari y se elige con un toque.
