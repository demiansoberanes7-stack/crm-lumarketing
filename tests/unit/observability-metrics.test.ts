import diagnosticsChannel from "node:diagnostics_channel";
import { beforeEach, describe, expect, it } from "vitest";
import {
  beginWorkerCycle,
  finishWorkerCycle,
  markWorkerStartupFailed,
  observeExternalCall,
  registerWorker,
  resetMetricsForTests,
  runtimeMetricsSnapshot,
  startRuntimeMonitoring,
  workerHealthSnapshot,
  withHttpObservation,
} from "@/server/observability/metrics";

describe("ENG-01 runtime metrics", () => {
  beforeEach(() => resetMetricsForTests());

  it("uses bounded route labels and does not retain identifiers or query values", async () => {
    const handler = withHttpObservation(async (_req: Request) => Response.json({ ok: true }, { status: 200 }));
    await handler(new Request("https://crm.test/api/contacts/ct_customer_123?phone=%2B15550101010"));

    const snapshot = runtimeMetricsSnapshot();
    const request = snapshot.histograms.find((series) => series.name === "http_request_duration_ms");
    expect(snapshot.http.requestsTotal).toBe(1);
    expect(snapshot.http.requestsLast60s).toBe(1);
    expect(request?.labels).toMatchObject({ route: "api:contacts", method: "GET", status: "2xx" });
    expect(JSON.stringify(snapshot)).not.toContain("ct_customer_123");
    expect(JSON.stringify(snapshot)).not.toContain("15550101010");
  });

  it("records external provider status and duration without response content", async () => {
    await expect(observeExternalCall("llm", async () => ({ status: 503, body: "private message" }), (result) => result.status))
      .resolves.toMatchObject({ status: 503 });

    const snapshot = runtimeMetricsSnapshot();
    const metric = snapshot.histograms.find((series) => series.name === "external_call_duration_ms");
    expect(metric?.labels).toMatchObject({ provider: "llm", outcome: "server_error" });
    expect(JSON.stringify(snapshot)).not.toContain("private message");
  });

  it("splits driver pool wait and query round-trip without retaining SQL or parameters", () => {
    startRuntimeMonitoring();
    diagnosticsChannel.channel("tracing:postgres:query:asyncEnd").publish({
      queued: 100,
      sent: 112,
      firstByte: 131,
      complete: 140,
      command: "SELECT",
      query: "select private_note from contact where phone = $1",
      parameters: ["+15550101010"],
      database: "private_database_name",
    });
    diagnosticsChannel.channel("postgres:pool").publish({
      event: "wait",
      stats: { waiting: 2 },
      database: "private_database_name",
    });

    const snapshot = runtimeMetricsSnapshot();
    const poolWait = snapshot.histograms.find((series) => series.name === "db_pool_wait_ms");
    const queryRoundTrip = snapshot.histograms.find((series) => series.name === "db_query_round_trip_ms");
    const firstByte = snapshot.histograms.find((series) => series.name === "db_first_byte_ms");
    const resultTransfer = snapshot.histograms.find((series) => series.name === "db_result_transfer_ms");
    expect(poolWait).toMatchObject({ labels: { command: "SELECT" }, meanMs: 12 });
    expect(queryRoundTrip).toMatchObject({ labels: { command: "SELECT", outcome: "success" }, meanMs: 28 });
    expect(firstByte).toMatchObject({ labels: { command: "SELECT", outcome: "success" }, meanMs: 19 });
    expect(resultTransfer).toMatchObject({ labels: { command: "SELECT", outcome: "success" }, meanMs: 9 });
    expect(snapshot.database.poolWaiting).toBe(2);

    diagnosticsChannel.channel("tracing:postgres:query:asyncEnd").publish({
      queued: 200,
      sent: 201,
      firstByte: 202,
      complete: 204,
      command: "UPDATE",
      error: new Error("private database detail"),
      query: "update contact set phone = $1",
      parameters: ["+15550101010"],
    });
    const afterFailure = runtimeMetricsSnapshot();
    const failedQuery = afterFailure.histograms.find((series) =>
      series.name === "db_query_round_trip_ms" && series.labels.command === "UPDATE"
    );
    expect(failedQuery).toMatchObject({ labels: { command: "UPDATE", outcome: "error" }, count: 1 });
    const serialized = JSON.stringify(snapshot);
    expect(serialized).not.toContain("private_note");
    expect(serialized).not.toContain("15550101010");
    expect(serialized).not.toContain("private_database_name");
    expect(JSON.stringify(afterFailure)).not.toContain("private database detail");
    expect(JSON.stringify(afterFailure)).not.toContain("15550101010");
  });

  it("detects a worker that started a cycle but has not made progress", () => {
    registerWorker("agent_turn", 1_000);
    beginWorkerCycle("agent_turn");
    const [worker] = workerHealthSnapshot(Date.now() + 61_000);
    expect(worker).toMatchObject({ name: "agent_turn", status: "stalled", inFlight: 1 });
  });

  it("records worker cycle counters and duration", () => {
    registerWorker("inbound_webhook", 1_000);
    const startedAt = beginWorkerCycle("inbound_webhook");
    finishWorkerCycle("inbound_webhook", startedAt, { ok: true, processed: 3, retried: 1 });

    const snapshot = runtimeMetricsSnapshot();
    expect(snapshot.workers[0]).toMatchObject({
      name: "inbound_webhook",
      status: "healthy",
      cycles: 1,
      processed: 3,
      retried: 1,
    });
    expect(snapshot.histograms.some((series) => series.name === "worker_cycle_duration_ms")).toBe(true);
  });

  it("makes startup failures visible instead of equating timer state with progress", () => {
    markWorkerStartupFailed("business_outbox", 2_000);
    expect(workerHealthSnapshot()[0]).toMatchObject({
      name: "business_outbox",
      status: "startup_failed",
      lastSuccessAt: null,
    });
  });

  it("reports a started timer as starting until its first successful cycle", () => {
    registerWorker("mcp_maintenance", 3_600_000);
    expect(workerHealthSnapshot()[0]).toMatchObject({
      name: "mcp_maintenance",
      status: "starting",
      lastCycleAt: null,
    });
  });
});
