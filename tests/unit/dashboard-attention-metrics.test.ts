import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { approximateStageRecords, percentageOrNull, weightedStageAverage } from "@/server/dashboard/attention-metrics";

const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("cálculos del dashboard de Atención y Ventas", () => {
  it("no fabrica un porcentaje si no hay denominador", () => {
    expect(percentageOrNull(0, 0)).toBeNull();
    expect(percentageOrNull(3, 0)).toBeNull();
    expect(percentageOrNull(7, 10)).toBe(70);
  });

  it("pondera las estancias por transición y expone las aproximadas", () => {
    const rows = [
      { avg_days: 10, records: 2, approximate_records: 1 },
      { avg_days: 4, records: 3, approximate_records: 0 },
    ];
    expect(weightedStageAverage(rows)).toBe(6.4);
    expect(approximateStageRecords(rows)).toBe(1);
    expect(weightedStageAverage([])).toBeNull();
  });
});

describe("consultas reales de métricas", () => {
  const query = readSource("../../src/server/dashboard/query.ts");

  it("mide espera por último mensaje entrante y excluye conversaciones de prueba", () => {
    expect(query).toContain("latest_conversation_message.direction = 'in'");
    expect(query).toContain("conversation.is_test = false");
    expect(query).toContain("'waitingCount'");
    expect(query).toContain("last_in_at");
  });

  it("primera respuesta es el primer mensaje saliente posterior al primer entrante", () => {
    expect(query).toContain("min(message.created_at) as first_in_at");
    expect(query).toContain("response.created_at > conversation_first_in.first_in_at");
    expect(query).toContain("response.organization_id = ${orgId}");
    expect(query).toContain("percentile_cont(0.5)");
  });

  it("el SLA solo incluye conversaciones respondidas o cuyo plazo ya venció", () => {
    expect(query).toContain("first_in_at <= ${localNow} - interval '15 minutes'");
    expect(query).toContain("within_15_minutes");
  });

  it("agrupa mensajes entrantes en la zona horaria del negocio", () => {
    expect(query).toContain("message.created_at at time zone 'UTC') at time zone ${timezone}");
    expect(query).toContain("message.direction = 'in'");
  });

  it("cuenta respuestas IA sobre todos los mensajes salientes", () => {
    expect(query).toContain("count(*) filter (where ai_generated = true)::int as ai_replies");
    expect(query).toContain("message.direction = 'out'");
  });

  it("limita seguimiento a prospectos abiertos y toma todas las actividades registradas", () => {
    expect(query).toContain("pipeline_stage.pipeline = 'prospectos'");
    expect(query).toContain("pipeline_stage.kind in ('open', 'qualified')");
    expect(query).toContain("lead.last_activity_at");
    expect(query).toContain("event.occurred_at");
    expect(query).toContain("message.created_at");
    expect(query).toContain("booking.updated_at");
    expect(query).toContain("touched_at <= ${localSevenDaysAgo}");
  });

  it("calcula estancias por transiciones consecutivas e indica aproximaciones", () => {
    expect(query).toContain("inner join lateral (");
    expect(query).toContain("next_event.occurred_at, next_event.approximate");
    expect(query).toContain("event.organization_id = ${orgId}");
    expect(query).toContain("count(*) filter (where approximate)::int as approximate_records");
  });

  it("cuenta leads únicos con booking no cancelado y no de prueba", () => {
    expect(query).toContain("count(distinct lead.id)::int as leads");
    expect(query).toContain("booking.is_test = false and booking.status <> 'cancelada'");
  });

  it("normaliza motivos legacy de pérdida", () => {
    expect(query).toContain("lead_stage_event.to_stage_kind = 'lost'");
    expect(query).toContain("loss_reason = 'no_es_perfil' then 'fuera_de_alcance'");
    expect(query).toContain("loss_reason is null then 'sin_motivo'");
  });

  it("agrupa cotizaciones por mes en la zona horaria del negocio", () => {
    expect(query).toContain("months_local as (select to_char(m, 'YYYY-MM') as month from generate_series(date_trunc('month', ${localFrom}), ${localNow}, interval '1 month') m)");
    expect(query).toContain("to_char((q.created_at at time zone 'UTC') at time zone ${timezone}, 'YYYY-MM') = months_local.month");
  });

  it("resume el pipeline de prospectos con resumen y series por etapa", () => {
    expect(query).toContain("pipeline_stage.pipeline = 'prospectos'");
    expect(query).toContain("'pipelineSummary', (select jsonb_build_object('total', total, 'active', active, 'won', won) from pipeline_summary)");
    expect(query).toContain("'stageStream', ${list(sql`select week, stage, count from stage_weeks order by week, stage`)}");
  });

  it("calcula estancias por etapa con alias explícito y ventana por lead", () => {
    expect(query).toContain("from lead_stage_event event");
    expect(query).toContain("where event.organization_id = ${orgId} and lead.archived_at is null");
    expect(query).toContain("lead(event.occurred_at) over (partition by event.lead_id order by event.occurred_at, event.id)");
    expect(query).toContain("stage_intervals.started_at < weeks.week_start + interval '1 week'");
    expect(query).toContain("coalesce(stage_intervals.ended_at, ${localNow}) > weeks.week_start");
  });

  it("agrupa clientes por origen e incluye los que no tienen", () => {
    expect(query).toContain("customer_since is not null and customer_since >= ${localFrom}");
    expect(query).toContain("coalesce(nullif(trim(source), ''), 'Sin origen')");
  });

  it("aplica scope tenant a las consultas de métricas", () => {
    for (const table of ["message", "conversation", "lead", "leadStageEvent", "contact"]) {
      expect(query).toContain(`scope(schema.${table})`);
    }
  });
});

describe("enlaces de los KPIs a las listas filtradas", () => {
  it("espera abre Bandeja y seguimiento abre prospectos filtrados", () => {
    const dashboard = readSource("../../src/components/dashboard/dashboard-client.tsx");
    const inbox = readSource("../../src/components/inbox/conversation-list.tsx");
    const pipeline = readSource("../../src/components/pipeline/pipeline-client.tsx");
    expect(dashboard).toContain("/inbox?filter=waiting");
    expect(inbox).toContain('searchParams.get("filter") === "waiting"');
    expect(inbox).toContain('c.lastMessageDirection === "in"');
    expect(dashboard).toContain("/pipeline?pipeline=prospectos&sinSeguimiento=1");
    expect(pipeline).toContain('params.get("sinSeguimiento") === "1"');
    expect(pipeline).toContain('params.set("sinSeguimiento", "1")');
  });
});
