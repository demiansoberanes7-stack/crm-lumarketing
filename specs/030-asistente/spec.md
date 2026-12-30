# 030 · Qué puede hacer la IA de Inicio

Pedido del dueño: que la IA de apoyo funcione como asistente completo y que se puedan encender y
apagar sus funciones. Esta es la etapa 1 de [ia-y-sistema.md](../../docs/ia-y-sistema.md): los
interruptores y una sola puerta para ejecutar.

## Historias

1. **Como propietario**, en Ajustes → Agente → Capacidades elijo por función: Apagada, Pide permiso
   o Lo hace sola.
2. **Como cualquier persona del equipo**, cuando la función pide permiso veo en Inicio qué se va a
   hacer y pulso «Hacer» o «Descartar».

## Reglas

- El nivel máximo vive en el código. Escribir a clientes, cotizar y ganar nunca se hacen sin permiso.
- El nivel es del negocio y el permiso es de la persona: vale el más estricto.
- Solo acepta una propuesta quien la pidió. Al aceptar se comprueba todo otra vez.
- Una propuesta se ejecuta una sola vez, vence a las 24 horas y dice el resultado real.
- Perder una oportunidad pide motivo: se hace en el Pipeline.
- Si cambió el precio, la cotización aprobada ya no vale.
- Sin `asistente` en `FUNCIONES_NUEVAS`, Inicio actúa como antes y las rutas nuevas contestan 404.

## Datos

Migración `0205_asistente_funciones`: `assistant_capability` (nivel por negocio) y
`assistant_action` (qué se propuso o hizo, quién lo pidió y cómo terminó). Solo agrega tablas.
Volver a la versión anterior no exige deshacerla.

## Fuera de esta etapa

Memoria entre órdenes, varios pasos, citas, recordatorios, seguimientos, reparto y propuestas por
iniciativa propia. El agente que contesta a clientes no cambia.

## Se acepta si

Apagar una función la bloquea aunque el modelo la pida; tres toques a la vez mandan un solo mensaje;
un asesor no alcanza lo ajeno; otro negocio no ve nada; un envío fallido no dice «listo»; la tarjeta
cabe en un teléfono y sigue ahí al reabrir la conversación.
