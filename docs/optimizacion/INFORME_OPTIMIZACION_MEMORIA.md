# Memoria

Valores reportados: 733.5 MB de proceso y 268 / 310.7 MB de heap. La diferencia es memoria fuera del heap: código de Node y Next, `sharp` y archivos leídos completos.

## Hallazgos

- **No hay evidencia de fuga.** Tampoco se puede descartar: 47 minutos de actividad no bastan. El panel ahora mide el crecimiento por hora.
- Cada descarga ponía el archivo entero en memoria. Ahora va por partes.
- Los cachés del Dashboard no tenían tope ni soltaban lo vencido. Ahora sí.
- Decodificar fotos no tenía límite de trabajos a la vez en las vistas nuevas; quedó en dos.

## Prueba

20 descargas simultáneas de 95 MB (1.9 GB): la RAM pasó de 634 a 676 MB y las 20 coincidieron por SHA-256. No se midió la versión anterior con esa carga; por su código, necesitaba tener cada archivo completo.

La RAM en reposo **no bajó**: 513 MB antes y 519 MB después, con el mismo ejercicio.

Las cargas todavía pasan completas por memoria (`formData`), con topes de 10 a 20 MB por archivo y 100 MB en el chat.
