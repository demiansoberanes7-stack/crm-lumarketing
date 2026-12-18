import { safeDivide, safePercent } from "@/server/metrics/compute";
import { getBusinessSettings } from "@/server/business-settings";
import {
  buildAlerts,
  buildCustomerValues,
  analyzeExperiments,
  evaluateModel,
  recommendProperties,
  buildDaysOnMarket,
  buildForecast,
  buildOperationProfitability,
  buildPredictionDrift,
  buildQualityReport,
  buildRetrainPlan,
  buildPricePerM2,
  buildPriceVsClose,
  buildAdvisorScorecards,
  buildFunnel,
  buildResponseSummary,
  buildRentalPortfolio,
  buildSourceCloseRates,
  scoreLeads,
  buildWindow,
  card,
} from "./compute";
import {
  queryAdvisors,
  queryAlerts,
  queryClosedOffers,
  queryConversations,
  queryCustomerValue,
  queryExperimentAssignments,
  queryHeadlines,
  queryLeadFeatures,
  queryModelVersions,
  queryMonthlyPerformance,
  queryPredictionLogs,
  queryProperties,
  queryQualityCounts,
  queryRentals,
  querySourceLeads,
  queryStageDefinitions,
  queryStageEvents,
  queryTargets,
} from "./query";
import { ensureRealEstatePhase1Schema } from "./schema";
import type { Period, RealEstateAnalytics, Scope } from "./types";

function dedupe<T extends { id?: string; leadId?: string; conversationId?: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = row.conversationId ?? row.leadId ?? row.id ?? "";
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function actionForRate(value: number | null, previous: number | null): string {
  if (value == null) return "Captura etapas del pipeline para poder medir la conversión.";
  if (previous != null && value < previous) return "La tasa bajó contra el periodo anterior: revisa las etapas con mayor pérdida antes de subir volumen.";
  if (value < 20) return "Prioriza la etapa con peor conversión y revisa motivos de pérdida.";
  return "Mantén el embudo actual y revisa las alertas operativas antes de ampliar inversión.";
}

export async function getRealEstateAnalytics(
  organizationId: string,
  period: Period,
  scope: Scope,
  now = new Date()
): Promise<RealEstateAnalytics> {
  await ensureRealEstatePhase1Schema();
  const window = buildWindow(period, now);
  const { admin, userId } = scope;

  const [events, sourceLeads, conversations, advisors, alerts, current, previous, customerRows, rentalRows, propertyRows, closedOffers, monthly, targets, leadFeatures, experimentRows, qualityCounts, predictionLogs, versions, businessSettings, stageDefinitions] = await Promise.all([
    queryStageEvents(organizationId, window, admin, userId),
    querySourceLeads(organizationId, window, admin, userId),
    queryConversations(organizationId, window, admin, userId),
    queryAdvisors(organizationId, window, admin, userId),
    queryAlerts(organizationId, now, admin, userId),
    queryHeadlines(organizationId, window, admin, userId),
    queryHeadlines(organizationId, { ...window, from: window.prevFrom, to: window.prevTo }, admin, userId),
    queryCustomerValue(organizationId, admin, userId),
    queryRentals(organizationId, admin, userId),
    queryProperties(organizationId, admin, userId),
    queryClosedOffers(organizationId, admin, userId),
    queryMonthlyPerformance(organizationId, admin, userId, now),
    queryTargets(organizationId, admin, userId),
    queryLeadFeatures(organizationId, window, admin, userId),
    queryExperimentAssignments(organizationId, admin, userId),
    queryQualityCounts(organizationId, admin),
    queryPredictionLogs(organizationId, admin),
    queryModelVersions(organizationId, admin),
    getBusinessSettings(organizationId),
    queryStageDefinitions(organizationId),
  ]);

  const funnel = buildFunnel(events, stageDefinitions);
  const sources = buildSourceCloseRates(dedupe(sourceLeads));
  const response = buildResponseSummary(dedupe(conversations));
  const scorecards = buildAdvisorScorecards(advisors, new Map());
  const operationalAlerts = buildAlerts(alerts);
  const customers = buildCustomerValues(customerRows, now);
  const rentals = buildRentalPortfolio(rentalRows, now);
  const priceVsClose = buildPriceVsClose(closedOffers);
  const daysOnMarket = buildDaysOnMarket(propertyRows, now);
  const pricePerM2 = buildPricePerM2(propertyRows);
  const operations = buildOperationProfitability(closedOffers);
  const teamHistory = monthly.filter((point) => point.userId === null);
  const forecast = buildForecast(teamHistory, targets.filter((target) => target.userId === null), now);
  const advisorIds = [...new Set([
    ...monthly.flatMap((point) => point.userId ? [point.userId] : []),
    ...targets.flatMap((target) => target.userId ? [target.userId] : []),
  ])];
  const advisorForecasts = advisorIds.map((advisorId) => {
    const points = monthly.filter((point) => point.userId === advisorId);
    const advisorTargets = targets.filter((target) => target.userId === advisorId);
    return { userId: advisorId, data: buildForecast(points, advisorTargets, now) };
  });
  forecast.advisorForecasts = advisorForecasts.map((item) => ({ userId: item.userId, forecast: item.data.forecast }));
  forecast.goals = [...forecast.goals, ...advisorForecasts.flatMap((item) => item.data.goals)];
  const scoredLeads = scoreLeads(leadFeatures.map((lead) => ({
    ...lead,
    rateBps: lead.rateBps ?? businessSettings.commissionRateBps,
  })), now);
  const baselineRate = safeDivide(scoredLeads.filter((lead) => lead.won).length, scoredLeads.length);
  const evaluation = evaluateModel(scoredLeads, baselineRate);
  const followUpToday = [...scoredLeads].filter((lead) => !lead.won).sort((a, b) => b.expectedValueCents - a.expectedValueCents).slice(0, 20);
  const recommendations = recommendProperties(customerRows, propertyRows);
  const experiments = analyzeExperiments(experimentRows);
  const quality = buildQualityReport(qualityCounts);
  const drift = buildPredictionDrift(predictionLogs);
  const retrainPlan = buildRetrainPlan(drift, versions.length);

  const closeRate = safePercent(current.wins, current.leads);
  const previousCloseRate = safePercent(previous.wins, previous.leads);
  const unanswered = operationalAlerts.filter((alert) => alert.kind === "visita_sin_resultado").length;
  const staleLeads = operationalAlerts.filter((alert) => alert.kind === "lead_sin_seguimiento").length;
  const quietProperties = operationalAlerts.filter((alert) => alert.kind === "propiedad_sin_actividad").length;

  return {
    period,
    window: {
      from: window.from,
      to: window.to,
      prevFrom: window.prevFrom,
      prevTo: window.prevTo,
      days: window.days,
    },
    scope,
    generatedAt: now.toISOString(),
    cards: [
      card({
        id: "tasa_cierre",
        title: "Tasa de cierre",
        definition: "Leads que llegaron a etapa ganada ÷ leads creados en el periodo.",
        decision: "Decidir dónde invertir: más volumen o mejor conversión.",
        value: closeRate,
        unit: "percent",
        previous: previousCloseRate,
        action: actionForRate(closeRate, previousCloseRate),
        available: closeRate != null,
        reason: closeRate == null ? "No hay leads en el periodo" : undefined,
        source: "lead, lead_stage_event, pipeline_stage",
        phase: 1,
      }),
      card({
        id: "leads_nuevos",
        title: "Leads nuevos",
        definition: "Leads creados en el periodo, limitados al asesor cuando corresponde.",
        decision: "Dimensionar carga comercial y comparar contra el periodo anterior.",
        value: current.leads,
        unit: "count",
        previous: previous.leads,
        action: current.leads < previous.leads
          ? "El volumen bajó: revisa fuentes antes de culpar al equipo."
          : "Volumen estable o en alza: verifica la capacidad de seguimiento.",
        available: true,
        source: "lead, contact",
        phase: 1,
      }),
      card({
        id: "primera_respuesta",
        title: "Primera respuesta (mediana)",
        definition: "Minutos entre el primer mensaje entrante y la primera respuesta saliente.",
        decision: "Detectar oportunidades perdidas por lentitud en la atención.",
        value: response.medianMinutes,
        unit: "hours",
        previous: null,
        action: response.medianMinutes == null
          ? "Captura primera entrada/respuesta: aún no hay conversaciones medibles."
          : response.medianMinutes > 60
            ? "La mediana supera una hora: asigna rotación de guardia."
            : "Respuesta dentro de la hora: mantener.",
        available: response.medianMinutes != null,
        reason: response.medianMinutes == null ? "Sin conversaciones con respuesta registrada" : undefined,
        source: "conversation.first_inbound_at, conversation.first_response_at",
        phase: 1,
      }),
      card({
        id: "leads_sin_seguimiento",
        title: "Leads sin seguimiento",
        definition: "Leads sin eventos de etapa en los últimos 7 días.",
        decision: "Elegir a qué lead contactar hoy.",
        value: staleLeads,
        unit: "count",
        previous: null,
        action: staleLeads > 0 ? "Llama primero a los leads con más días sin movimiento." : "Sin atrasos de seguimiento.",
        available: true,
        source: "lead, lead_stage_event",
        phase: 1,
      }),
      card({
        id: "visitas_sin_resultado",
        title: "Visitas sin resultado",
        definition: "Visitas pasadas sin visit_outcome registrado.",
        decision: "Cerrar el ciclo de visita para no perder señal de conversión.",
        value: unanswered,
        unit: "count",
        previous: null,
        action: unanswered > 0 ? "Pide al responsable que registre el resultado de cada visita." : "Todas las visitas tienen resultado.",
        available: true,
        source: "booking.activity_type, booking.visit_outcome",
        phase: 1,
      }),
      card({
        id: "propiedades_sin_actividad",
        title: "Propiedades sin actividad",
        definition: "Inmuebles disponibles sin ofertas en los últimos 30 días.",
        decision: "Detectar inventario estancado antes de bajar precio.",
        value: quietProperties,
        unit: "count",
        previous: null,
        action: quietProperties > 0 ? "Revisa precio, fotos y difusión de esas propiedades." : "Sin inventario estancado detectado.",
        available: true,
        source: "catalog_product, property_offer",
        phase: 1,
      }),
      card({
        id: "mrr",
        title: "Ingreso recurrente mensual",
        definition: "Suma de rentas mensuales de contratos vigentes.",
        decision: "Conocer la base estable de ingresos antes de invertir en adquisición.",
        value: rentals.mrrCents,
        unit: "currency",
        previous: null,
        action: rentals.mrrCents > 0
          ? "Proteger la cartera vigente: revisar vencimientos y riesgo de renovación."
          : "Aún no hay contratos vigentes; esta métrica se activa al capturar rentas.",
        available: rentals.activeContracts > 0,
        reason: rentals.activeContracts === 0 ? "Sin contratos vigentes" : undefined,
        source: "rental_contract.monthly_rent, rental_contract.status",
        phase: 2,
      }),
      card({
        id: "contratos_por_vencer",
        title: "Contratos por vencer (60 días)",
        definition: "Contratos vigentes con fin en los próximos 60 días.",
        decision: "Anticipar renovaciones y evitar vacancia.",
        value: rentals.expiringSoon,
        unit: "count",
        previous: null,
        action: rentals.expiringSoon > 0 ? "Iniciar conversación de renovación con esos inquilinos." : "Sin vencimientos próximos.",
        available: true,
        source: "rental_contract.end_date",
        phase: 2,
      }),
      card({
        id: "riesgo_renovacion",
        title: "Riesgo de no renovación",
        definition: "Contratos por vencer sin pago registrado en los últimos 45 días.",
        decision: "Priorizar gestiones de cobro y renovación.",
        value: rentals.renewalRisk,
        unit: "count",
        previous: null,
        action: rentals.renewalRisk > 0 ? "Contactar primero estos contratos: vencen pronto y no hay pago reciente." : "Sin riesgo detectado en la ventana.",
        available: true,
        source: "rental_contract, charge, payment",
        phase: 2,
      }),
      card({
        id: "clientes_prioritarios",
        title: "Clientes con atención prioritaria",
        definition: "Clientes de alto valor o dormidos con valor acumulado.",
        decision: "Repartir la agenda diaria de seguimiento.",
        value: customers.filter((customer) => customer.priority).length,
        unit: "count",
        previous: null,
        action: "Llamar primero a clientes de alto valor y reactivar los dormidos.",
        available: customers.length > 0,
        reason: customers.length === 0 ? "Sin clientes con valor computable" : undefined,
        source: "property_offer, rental_contract, contact, attribution_event",
        phase: 2,
      }),
      card({
        id: "descuento_promedio",
        title: "Descuento promedio (lista → cierre)",
        definition: "Promedio de (precio de lista − precio de cierre) ÷ precio de lista por tipo y zona.",
        decision: "Calibrar precios de lista y detectar zonas donde se negocia demasiado.",
        value: priceVsClose.length
          ? Math.round((priceVsClose.reduce((sum, row) => sum + (row.avgDiscountPct ?? 0), 0) / priceVsClose.length) * 10) / 10
          : null,
        unit: "percent",
        previous: null,
        action: "Si el descuento supera 10 %, revisar precios de lista antes de bajar comisión.",
        available: priceVsClose.some((row) => row.avgDiscountPct != null),
        reason: "Sin cierres con precio registrado",
        source: "property_offer.asking_price_cents, property_offer.closed_price_cents",
        phase: 3,
      }),
      card({
        id: "sobreprecio_senal",
        title: "Propiedades sobre el promedio de su zona",
        definition: "Inmuebles disponibles con más días en mercado que 1.3× el promedio de su zona.",
        decision: "Detectar sobreprecio antes de bajar precio o cambiar difusión.",
        value: daysOnMarket.filter((row) => row.overpricedSignal).length,
        unit: "count",
        previous: null,
        action: "Revisar precio por m² y calidad de fotos de esas propiedades.",
        available: propertyRows.length > 0,
        reason: "Sin inventario disponible",
        source: "catalog_product.created_at, catalog_product.zone",
        phase: 3,
      }),
      card({
        id: "comision_neta",
        title: "Comisión neta acumulada",
        definition: "Comisión estimada de cierres menos costos directos de la propiedad.",
        decision: "Evaluar rentabilidad real de cada operación.",
        value: operations.reduce((sum, row) => sum + row.netCommissionCents, 0),
        unit: "currency",
        previous: null,
        action: "Priorizar operaciones con comisión neta positiva; revisar costos de las negativas.",
        available: operations.length > 0,
        reason: "Sin cierres registrados",
        source: "property_offer, catalog_product.commission_rate_bps, product_cost_line",
        phase: 3,
      }),
      card({
        id: "pronostico_ingresos",
        title: "Ingresos proyectados (mes siguiente)",
        definition: "Promedio móvil de 3 meses ajustado por estacionalidad, con rango bajo/alto.",
        decision: "Planificar cobranza e inversión con un rango, no un número único.",
        value: forecast.forecast[0]?.baseCents ?? null,
        unit: "currency",
        previous: null,
        action: forecast.forecast[0]
          ? `Trabajar con el rango ${Math.round(forecast.forecast[0].lowCents / 100)}–${Math.round(forecast.forecast[0].highCents / 100)} MXN; no comprometer el punto central.`
          : "Se necesitan cierres históricos para proyectar.",
        available: forecast.history.length > 0,
        reason: "Sin historial de cierres",
        source: "lead_stage_event, lead.amount_cents",
        phase: 4,
      }),
      card({
        id: "avance_meta_proyectado",
        title: "Avance proyectado vs meta de equipo",
        definition: "Ingreso proyectado del mes ÷ meta registrada para ese mes.",
        decision: "Ajustar esfuerzo comercial antes de que termine el mes.",
        value: forecast.goals.find((goal) => goal.scope === "equipo")?.projectedPct ?? null,
        unit: "percent",
        previous: null,
        action: "Si la proyección queda por debajo del 100 %, revisar embudo y priorizar leads con mayor valor esperado.",
        available: forecast.goals.some((goal) => goal.scope === "equipo"),
        reason: "Sin meta de equipo capturada para los próximos meses",
        source: "analytics_target",
        phase: 4,
      }),
      card({
        id: "valor_esperado_hoy",
        title: "Seguimiento de mayor valor hoy",
        definition: "Leads abiertos ordenados por probabilidad de cierre × comisión estimada.",
        decision: "Elegir a qué lead llamar primero hoy.",
        value: followUpToday.reduce((sum, lead) => sum + lead.expectedValueCents, 0),
        unit: "currency",
        previous: null,
        action: followUpToday.length ? `Trabajar primero los ${followUpToday.length} leads de la lista.` : "No hay leads abiertos con valor computable.",
        available: followUpToday.length > 0,
        reason: "Sin leads abiertos en la ventana",
        source: "lead, lead_stage_event, conversation, booking, property_offer",
        phase: 5,
      }),
      card({
        id: "lift_modelo",
        title: "Mejora del modelo contra línea base",
        definition: "Incremento de valor esperado frente a asignar la tasa histórica a todos los leads.",
        decision: "Decidir si el puntaje merece reemplazar a la regla simple.",
        value: evaluation.liftPct,
        unit: "percent",
        previous: null,
        action: evaluation.reliable
          ? "Si la mejora es positiva y estable, usar el puntaje; si no, conservar la regla simple."
          : "Muestra insuficiente (<100 leads): usar la regla simple hasta acumular volumen.",
        available: evaluation.liftPct != null,
        reason: "Sin muestra suficiente para comparar",
        source: "lead, lead_stage_event, property_offer",
        phase: 5,
      }),
      card({
        id: "experimentos_activos",
        title: "Experimentos con muestra suficiente",
        definition: "Experimentos donde todas las variantes alcanzaron el mínimo de asignaciones.",
        decision: "Saber cuándo una comparación permite tomar decisión.",
        value: experiments.filter((experiment) => experiment.reliable).length,
        unit: "count",
        previous: null,
        action: experiments.some((experiment) => !experiment.reliable)
          ? "No concluyas sobre experimentos con muestra insuficiente; sigue asignando."
          : "Compara lift contra la variante control antes de adoptar una variante.",
        available: experiments.length > 0,
        reason: "Sin experimentos registrados",
        source: "analytics_experiment, analytics_experiment_assignment",
        phase: 6,
      }),
      card({
        id: "calidad_datos",
        title: "Campos críticos vacíos",
        definition: "Suma de contactos e inmuebles sin fuente, responsable, zona o superficie.",
        decision: "Corregir captura antes de confiar en métricas que dependen de esos campos.",
        value: quality.reduce((sum, issue) => sum + issue.missing, 0),
        unit: "count",
        previous: null,
        action: "Completar primero los campos con mayor porcentaje de vacíos.",
        available: quality.length > 0,
        reason: "Sin conteos de calidad",
        source: "contact, catalog_product",
        phase: 7,
      }),
      card({
        id: "deriva_predicciones",
        title: "Desviación de predicciones",
        definition: "Diferencia entre acierto observado y probabilidad promedio predicha por mes.",
        decision: "Decidir si el modelo sigue sirviendo o debe reentrenarse.",
        value: drift.at(-1)?.driftPct ?? null,
        unit: "percent",
        previous: null,
        action: retrainPlan,
        available: drift.length > 0,
        reason: "Sin predicciones registradas",
        source: "analytics_prediction_log",
        phase: 7,
      }),
    ],
    phase1: {
      funnel,
      sources,
      response,
      advisors: scorecards,
      alerts: operationalAlerts,
    },
    phase2: {
      customers,
      rentals,
    },
    phase3: {
      priceVsClose,
      daysOnMarket,
      pricePerM2,
      operations,
    },
    phase4: forecast,
    phase5: {
      scoredLeads: scoredLeads.slice(0, 50),
      followUpToday,
      recommendations,
      evaluation,
      modelVersion: "rule-logistic-v1",
    },
    phase6: { experiments },
    phase7: { quality, drift, versions, retrainPlan },
    limitations: [
      "Histogramas y agregados son del proceso actual; se recalculan por periodo.",
      "La tasa de cierre usa etapas ganadas dentro del periodo, no fecha de cierre persistida.",
      "La primera respuesta requiere datos capturados tras la migración 0142.",
      "Comisión y precio de cierre se capturan desde la fase 3; operaciones anteriores pueden no tenerlos.",
      "Vista de asesor filtra por contact.assigned_user_id y booking.user_id; no muestra otros asesores.",
      "Pronóstico usa media móvil de 3 meses; con menos de 6 meses de historia el rango es una suposición amplia, no una predicción calibrada.",
      "Puntaje de cierre es un modelo logístico transparente con pesos fijos; requiere ≥100 leads para evaluar mejora y no usa datos personales adicionales a los ya autorizados.",
      "Experimentos requieren 100 asignaciones por variante; con menos se muestra advertencia, nunca una conclusión.",
      "Calidad, deriva y versiones son visibles solo para administración; un asesor no registra métricas de modelo.",
    ],
  };
}
