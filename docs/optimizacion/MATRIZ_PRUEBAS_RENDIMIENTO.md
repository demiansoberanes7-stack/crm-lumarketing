# Pruebas

| Qué | Cómo | Resultado |
|---|---|---|
| Suite unitaria | `pnpm test` | 3,278 en verde |
| Original idéntico (SHA-256), resolución, nombre con acentos | `scripts/e2e-archivos.mjs` | Bien |
| 4 cargas y 12 descargas de 9 MB a la vez | mismo | Bien |
| Otro negocio y sin sesión: 404 y 401, incluidas las versiones | mismo | Bien |
| Archivo disfrazado de PDF o demasiado grande | mismo | Rechazados |
| Repetidos: unir, borrar uno, otro negocio aparte | mismo | Bien |
| 20 descargas de 95 MB | medición local | +42 MB de RAM |
| Caché: caducidad, olvido a media lectura, tope, errores | `tests/unit/ttl-cache.test.ts` | Bien |
| Mismas respuestas antes y después | 25 respuestas comparadas | 21 idénticas; 4 difieren solo en minutos de espera |
| Avisos, Bandeja, permisos, captación, deudas, calendario, celular, buscador | recorridos existentes | Bien |
| Latencia | ver `INFORME_OPTIMIZACION_LATENCIA.md` | — |

## No probado

- iPhone, iPad y Safari reales: se usó Chrome con medidas de iPhone.
- El hosting real: disco, enlaces duros y CPU de Hostinger.
- Envíos reales por WhatsApp de fotos con la copia de 1600 px.
- Carga sostenida de horas.
