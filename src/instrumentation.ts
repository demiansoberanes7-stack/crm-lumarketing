/**
 * Hook de arranque de Next. El trabajo real vive en instrumentation-node.ts
 * (import dinámico condicionado al runtime para que el bundler edge no
 * intente resolver dependencias de Node como `postgres`).
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { markWorkerStartupFailed, startRuntimeMonitoring } = await import("./server/observability/metrics");
    startRuntimeMonitoring();

    // Some managed Next hosts launch the traced standalone server directly and
    // do not execute package.json's start script. Migrate in the awaited Next
    // instrumentation hook too, before background workers or request traffic.
    const { applyDatabaseMigrations } = await import("./server/database-migrations");
    await applyDatabaseMigrations();

    // Un fallo de BD/configuración de un worker no debe impedir que Next levante:
    // de lo contrario Hostinger solo muestra un 500 del proxy y ni `/api/health`
    // queda disponible para diagnosticar la instancia.
    async function start(
      label: string,
      worker: () => Promise<void>,
      metricWorker?: {
        name:
          | "agent_turn"
          | "inbound_webhook"
          | "automation"
          | "business_outbox"
          | "broadcast"
          | "google_business"
          | "meta_ads"
          | "comments"
          | "mercado_libre"
          | "email"
          | "agenda"
          | "cleanup_backup"
          | "mcp_maintenance";
        pollMs: number;
      }
    ): Promise<void> {
      try {
        await worker();
      } catch (error) {
        if (metricWorker) markWorkerStartupFailed(metricWorker.name, metricWorker.pollMs);
        console.error(`[boot] ${label} no pudo iniciar; continuará desactivado:`, error);
      }
    }

    const { cleanupOrphanRuns } = await import("./instrumentation-node");
    await cleanupOrphanRuns();
    const { startAgentTurnWorker } = await import("./server/ai/queue");
    await start("worker IA", startAgentTurnWorker, { name: "agent_turn", pollMs: 1_000 });
    // Eventos autenticados ya confirmados al proveedor: recupera pendientes tras
    // reinicios y los reclama desde PostgreSQL sin una cola externa.
    const { startInboundWebhookWorker } = await import("./server/webhooks/inbound-queue");
    await start("worker de webhooks", startInboundWebhookWorker, { name: "inbound_webhook", pollMs: 1_000 });
    const { startBusinessEventOutboxWorker } = await import("./server/events/business-outbox-worker");
    await start("worker de outbox de eventos", startBusinessEventOutboxWorker, { name: "business_outbox", pollMs: 2_000 });
    const { subscribeAutomationTriggers } = await import("./server/automation-triggers");
    await start("disparadores de automatizaciones", async () => {
      await subscribeAutomationTriggers();
    });
    const { startAutomationWorker } = await import("./server/automation-queue");
    await start("worker de automatizaciones", startAutomationWorker, { name: "automation", pollMs: 5_000 });
    const { startBroadcastWorker } = await import("./server/broadcast-queue");
    await start("worker de campañas", startBroadcastWorker, { name: "broadcast", pollMs: 2_000 });
    // Los pollers consultan su propia bandera en cada barrido; si uno falla al
    // arrancar, el resto de la aplicación y los demás workers siguen disponibles.
    const { startGoogleBusinessWorker } = await import("./server/google-business/poller");
    await start("worker de Google Business", startGoogleBusinessWorker, { name: "google_business", pollMs: 300_000 });
    const { startMetaAdsWorker } = await import("./server/ads/poller");
    await start("worker de Meta Ads", startMetaAdsWorker, { name: "meta_ads", pollMs: 900_000 });
    const { startCommentsWorker } = await import("./server/comments/poller");
    await start("worker de comentarios", startCommentsWorker, { name: "comments", pollMs: 300_000 });
    const { startMercadoLibreWorker } = await import("./server/mercado-libre/poller");
    await start("worker de Mercado Libre", startMercadoLibreWorker, { name: "mercado_libre", pollMs: 180_000 });
    const { startEmailWorker } = await import("./server/email/poller");
    await start("worker de correo", startEmailWorker, { name: "email", pollMs: 180_000 });
    const { startAgendaWorker } = await import("./server/agenda/poller");
    await start("worker de agenda", startAgendaWorker, { name: "agenda", pollMs: 300_000 });
    const { startCleanupBackupPruner } = await import("./server/data-cleanup");
    await start("purga de respaldos de limpieza", startCleanupBackupPruner, { name: "cleanup_backup", pollMs: 3_600_000 });
    const { startMcpMaintenance } = await import("./server/mcp/maintenance");
    await start("mantenimiento MCP", startMcpMaintenance, { name: "mcp_maintenance", pollMs: 3_600_000 });
  }
}
