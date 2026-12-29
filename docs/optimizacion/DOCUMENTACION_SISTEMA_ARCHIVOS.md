# Sistema de archivos

## Qué había

| Archivo | Dónde se guarda (`MEDIA_DIR/<negocio>/`) | Referencia | Se sube por |
|---|---|---|---|
| Adjuntos de conversaciones: fotos, audios, videos, documentos | `<id>` | `media_asset.storage_path` | `src/server/whatsapp/media.ts` |
| Fotos del inventario | `catalog/` | `product_image`, `quote_item.image_storage_path` | `src/app/api/catalog/[id]/images` |
| Documentos de expedientes (solo PDF, 10 MiB) | `expedientes/` | `expediente_documento` | `src/app/api/expedientes/documentos` |
| Evidencias en notas de clientes | `contacts/notes/` | `contact_note_attachment` | `src/app/api/contacts/[id]/notes` |
| Fotos y logos de asesores | `advisor/` | `advisor_portal` | `src/app/api/settings/advisor-portals/media` |
| Logotipos y favicon | raíz | `organization.metadata` | `src/app/api/settings/business/logo` |
| Publicaciones, plantillas Word, conocimiento de la IA | `social/`, `contratos/`, `copilot/` | cada módulo | cada módulo |

Todo vive en el disco del servidor. La regla del proyecto prohíbe un almacenamiento externo como dependencia del núcleo.

## Defectos encontrados y corregidos

1. **Las fotos del inventario perdían su original.** El navegador las reducía a 1600 px antes de subirlas. Ahora sube el archivo elegido. Las que ya se subieron reducidas no se pueden recuperar.
2. **«Descargar» podía entregar una copia.** `/api/media/[id]` elegía WebP según el navegador y le ponía el nombre del original.
3. **Los archivos se leían completos a memoria** en cada descarga.
4. **Abrir un documento leía las filas de todos los del negocio** (`expedientes/documentos/[id]`).
5. **Limpiar adjuntos del chat no borraba el archivo.** La ruta guardada incluye el negocio y se buscaba `<negocio>/<negocio>/<archivo>`.
6. **Fotos de lado.** La versión WebP ignoraba el giro que anota la cámara.
7. **Nombres con acentos** se convertían en guiones bajos.

## Cómo se pide un archivo

| Dirección | Entrega |
|---|---|
| `?v=thumb` | WebP de 360 px, para listas |
| `?v=preview` | WebP de 1280 px, para verlo |
| `?v=doc` | JPEG de 1600 px, derecho: PDF, WhatsApp y redes |
| sin parámetros | La vista de siempre (WebP de 2560 px si existe) |
| `?download=1` | Los bytes originales, con su nombre |

Si el navegador no lee WebP o la imagen no se puede convertir, sale el original. Los permisos no cambian: los decide la misma ruta de antes.
