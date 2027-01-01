# Microinteracciones

Se encienden con `efectos` (o `todas`) en `FUNCIONES_NUEVAS`. Código propio en `src/components/effects/`, sin librerías.
Con «Reducir movimiento» del teléfono o la computadora no se animan y «Deshacer» no tiene límite de tiempo.

| Efecto | Dónde |
| --- | --- |
| Acordeón | Secciones plegables y desplegables de todo el CRM |
| Campana que suena | Cabecera, al llegar un aviso |
| Pestañas líquidas | Insumos, Crédito y Balance, Agente IA |
| Píldora con el aviso | Arriba, 5 segundos; al tocarla abre el aviso |
| Barra con burbuja | Cualquier barra deslizable: espera del agente, fotos |
| Nota de voz | Barras con el volumen real del micrófono |
| Emojis rápidos | Escribir en la Bandeja: en el «+» del celular y con la carita en pantallas de 1,400 px o más. Solo escriben, no envían |
| Letreros apilados | Enlace copiado y archivo subido |
| Jalar para actualizar | CRM instalado en el teléfono. Nunca donde hay algo escrito, ni en Ajustes, Agente, Hojas o Volantes |
| Arrastrar para ordenar | Fotos del alta; la foto se levanta |
| Cuenta para deshacer | Borrar un aviso y archivar correos: 10 segundos, se detiene con el puntero encima |
| Deslizar para confirmar | En el teléfono: eliminar sucursal, expediente, proyecto o crédito. Un toque lo cambia por el botón normal |
| Burbuja de escritura | Asistente de Inicio |
| Tarjeta que se inclina | Foto de cada propiedad, con ratón |
| Mantener presionado | Tarjetas del inventario: abre su menú |
| Batería | Nivel de cada insumo |
| Racha | Inicio: días seguidos con tareas propias terminadas, desde 2 |
| Buscador con acciones | ⌘K: agregar a inventario, agregar prospecto, compartir |
| Deslizar para borrar | Notificaciones (ya existía) |

La racha usa la última fecha de cambio de la tarea, porque el CRM no guarda cuándo se terminó.

No hay desbloqueo con patrón: sería un dibujo encima de una sesión ya abierta y no protegería los datos.

Para pedir un letrero desde otra pantalla: `toast("Enlace copiado")` de `src/components/effects/signals.ts`. Un error
nunca va ahí: se muestra junto a lo que falló.
