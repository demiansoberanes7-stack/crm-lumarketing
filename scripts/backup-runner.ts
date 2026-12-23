/**
 * Ejecutor externo de respaldos: `pnpm backup:run`. Lo usa el flujo «Respaldo
 * diario» de GitHub cuando el hosting no trae pg_dump o duerme el proceso.
 *
 * Solo necesita DATABASE_URL y ENCRYPTION_KEY; la conexión con Google ya está
 * cifrada en la base. El repositorio es público y sus registros también: aquí no
 * se imprime ningún detalle, el motivo de un fallo queda en el panel del CRM.
 */
export {}; // módulo, para poder usar await arriba

for (const name of ["DATABASE_URL", "ENCRYPTION_KEY"]) {
  if (!process.env[name]) {
    console.error(`[respaldo] Falta el secreto ${name}.`);
    process.exit(1);
  }
}
// El resto del entorno se valida entero, pero un respaldo no lo usa.
process.env.APP_BASE_URL ||= "http://localhost";
process.env.BETTER_AUTH_SECRET ||= "sin-uso-en-el-ejecutor";
process.env.META_WEBHOOK_VERIFY_TOKEN ||= "sin-uso-en-el-ejecutor";

const { runExternalBackupPass } = await import("@/server/backups/service");

try {
  const result = await runExternalBackupPass();
  if (!result.configured) {
    console.error("[respaldo] El CRM no tiene Google Drive conectado, o ENCRYPTION_KEY no es la del CRM.");
    process.exit(1);
  }
  console.log(`[respaldo] Trabajos procesados: ${result.processed}. Con fallo: ${result.failed}.`);
  process.exit(result.failed ? 1 : 0);
} catch {
  console.error("[respaldo] No se pudo completar. Revisa la conexión a la base y Respaldos externos en el CRM.");
  process.exit(1);
}
