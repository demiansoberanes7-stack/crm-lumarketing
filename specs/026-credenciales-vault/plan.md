# Plan

1. Extraer cifrado, descifrado tolerante y serialización de credenciales a un único módulo.
2. Centralizar resúmenes públicos y hacer que los helpers antiguos deleguen sin cambiar contratos.
3. Sustituir la respuesta con secretos completos por el resumen seguro.
4. Documentar el procedimiento de rotación sin ejecutarlo.
5. Cubrir con pruebas unitarias y pasar gates.
