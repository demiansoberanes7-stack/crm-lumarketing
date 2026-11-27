# Plan — Fotos privadas de propiedades

1. Añadir `property_photo`, FK tenant compuesta, índice org/property y único principal parcial; crear migración `0098_property_photos.sql`.
2. Añadir validador puro de imagen inmobiliaria (JPG/PNG, 10 MiB) con pruebas de firmas y límites.
3. Implementar servicio de subida bajo lock por propiedad, lista ordenada, borrado/renombrado de principal y lectura autorizada.
4. Implementar GET/POST de galería, DELETE de metadata/foto y GET de contenido privado.
5. Integrar fotos en DTO de propiedad sin exponer ruta de storage.
6. Aplicar migración y ejecutar pruebas/gate; validar que `/api/media/public` no sirve rutas `properties/`.
