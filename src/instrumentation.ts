import type { WorkerId } from "./server/worker-health";

/**
 * Hook de arranque de Next. El trabajo real vive en instrumentation-node.ts
 * (import dinámico condicionado al runtime para que el bundler edge no
 * intente resolver dependencias de Node como `postgres`).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    // Some managed Next hosts launch the traced standalone server directly and
    // do not execute package.json's start script. Migrate in the awaited Next
    // instrumentation hook too, before background workers or request traffic.
    const { applyDatabaseMigrations } = await import("./server/database-migrations");
    await applyDatabaseMigrations();
    // Con la base al día, los `ensure*Schema` de cada pantalla no vuelven a
    // mandar sus ALTER. Si la comprobación falla, siguen actuando como antes.
    const { verifySchema } = await import("./server/schema-state");
    await verifySchema().catch((error) =>
      console.error("[boot] no se pudo comprobar el esquema; siguen activos los respaldos:", error)
    );

    // Mejora la estabilidad, pero no es requisito para atender: si el usuario de
    // la base no puede cambiar su propio límite, se avisa y se sigue.
    const { applyStatementTimeout } = await import("./server/statement-timeout");
    await applyStatementTimeout().catch((error) =>
      console.error("[boot] no se pudo fijar el límite por consulta:", error)
    );

    // Un fallo de BD/configuración de un worker no debe impedir que Next levante:
    // de lo contrario Hostinger solo muestra un 500 del proxy y ni `/api/health`
    // queda disponible para diagnosticar la instancia.
    // El fallo queda registrado: `/api/health` lo nombra y el vigilante avisa.
    const { workerStarted, workerFailed } = await import("./server/worker-health");
    async function start(label: string, worker: () => Promise<void>, id?: WorkerId): Promise<void> {
      try {
        if (id) workerStarted(id);
        await worker();
      } catch (error) {
        if (id) workerFailed(id);
        console.error(`[boot] ${label} no pudo iniciar; continuará desactivado:`, error);
      }
    }

    const { cleanupOrphanRuns } = await import("./instrumentation-node");
    await cleanupOrphanRuns();
    const { startAgentTurnWorker } = await import("./server/ai/queue");
    await start("worker IA", startAgentTurnWorker, "agente");
    const { startVoiceWorker } = await import("./server/voice/queue");
    const { isTranscriptionEnabled } = await import("./lib/env");
    await start("worker de notas de voz", startVoiceWorker, isTranscriptionEnabled() ? "voz" : undefined);
    // Eventos autenticados ya confirmados al proveedor: recupera pendientes tras
    // reinicios y los reclama desde PostgreSQL sin una cola externa.
    const { startInboundWebhookWorker } = await import("./server/webhooks/inbound-queue");
    await start("worker de webhooks", startInboundWebhookWorker, "mensajes");
    const { startOutboundWebhookWorker } = await import("./server/webhooks/dispatcher");
    await start("worker de webhooks de salida", startOutboundWebhookWorker, "webhooks");
    const { startAutomationWorker } = await import("./server/automation-queue");
    await start("worker de automatizaciones", startAutomationWorker, "automatizaciones");
    const { startBroadcastWorker } = await import("./server/broadcast-queue");
    await start("worker de campañas", startBroadcastWorker, "campanas");
    // Los pollers consultan su propia bandera en cada barrido; si uno falla al
    // arrancar, el resto de la aplicación y los demás workers siguen disponibles.
    const { startGoogleBusinessWorker } = await import("./server/google-business/poller");
    await start("worker de Google Business", startGoogleBusinessWorker, "google-business");
    const { startMetaAdsWorker } = await import("./server/ads/poller");
    await start("worker de Meta Ads", startMetaAdsWorker, "anuncios");
    const { startMetaLeadsWorker } = await import("./server/meta-leads/worker");
    await start("formularios de Meta", startMetaLeadsWorker, "formularios-meta");
    const { startMetaAudiencesWorker } = await import("./server/meta-audiences/worker");
    await start("públicos de Meta", startMetaAudiencesWorker, "publicos-meta");
    const { startDistributionWorker } = await import("./server/distribution/worker");
    await start("reparto de prospectos", startDistributionWorker, "reparto");
    const { startCommentsWorker } = await import("./server/comments/poller");
    await start("worker de comentarios", startCommentsWorker, "comentarios");
    const { startMercadoLibreWorker } = await import("./server/mercado-libre/poller");
    await start("worker de Mercado Libre", startMercadoLibreWorker, "mercado-libre");
    const { startEmailWorker } = await import("./server/email/poller");
    await start("worker de correo", startEmailWorker, "correo");
    const { startAgendaWorker } = await import("./server/agenda/poller");
    await start("worker de agenda", startAgendaWorker, "agenda");
    const { notificationsEnabled } = await import("./server/notifications/flag");
    if (notificationsEnabled()) {
      const { startNotificationsWorker } = await import("./server/notifications/worker");
      await start("worker de notificaciones", startNotificationsWorker, "notificaciones");
    }
    const { startKeepAwake } = await import("./server/keep-awake");
    await start("visita propia", startKeepAwake);
    const { startCleanupBackupPruner } = await import("./server/data-cleanup");
    await start("purga de respaldos de limpieza", startCleanupBackupPruner);
    const { startRuntimeMonitor } = await import("./server/performance/runtime");
    await start("medidor de memoria", async () => startRuntimeMonitor());
    const { startFileIndex } = await import("./server/files/registry");
    await start("registro de archivos", startFileIndex);
    const { startRateLimitPurge } = await import("./lib/rate-limit");
    await start("limpieza de contadores de límite", startRateLimitPurge);
    const { featureOn } = await import("./server/features");
    if (featureOn("reportes")) {
      const { startReportsWorker } = await import("./server/reports");
      await start("reportes por correo", startReportsWorker);
    }
    if (featureOn("salud")) {
      const { startHealthWorker } = await import("./server/client-health");
      await start("salud de clientes", startHealthWorker);
    }
    if (featureOn("ads")) {
      const { startSocialWorker } = await import("./server/social/worker");
      await start("publicaciones en redes", startSocialWorker, "publicaciones");
    }
    const { auditEnabled } = await import("./server/audit/flag");
    if (auditEnabled()) {
      const { startAuditPurge } = await import("./server/audit/record");
      await start("purga del registro de actividad", startAuditPurge);
    }
    const { startMcpMaintenance } = await import("./server/mcp/maintenance");
    await start("mantenimiento MCP", startMcpMaintenance);
    // La cola durable se procesa solo en Node; su poller no bloquea el arranque
    // y únicamente ejecuta trabajos previamente configurados por el owner.
    const { startSaasBackupWorker, runDailyBackupOnce } = await import("./server/backups/service");
    await start("worker de respaldos SaaS", startSaasBackupWorker, "respaldos");
    // Respaldos diarios: solo si hay configuración cifrada y herramientas pg_*.
    // Un fallo aquí nunca bloquea el arranque ni toca producción.
    void runDailyBackupOnce()
      .catch((error) => console.error("[boot] respaldo diario no pudo iniciarse:", error));
    const backupTimer = setInterval(() => {
      void runDailyBackupOnce()
        .catch((error) => console.error("[backups] ciclo diario falló:", error));
    }, 60 * 60 * 1000);
    backupTimer.unref?.();
  }
}
