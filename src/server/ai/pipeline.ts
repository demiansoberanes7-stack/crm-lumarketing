import { isSuspended } from "@/server/saas/access";
import { recordEvent } from "@/server/notifications/events";
import { and, asc, desc, eq, gt, inArray, isNull, ne } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import type { Channel } from "@/lib/channels";
import { newId } from "@/lib/db/ids";
import { descNullsLast } from "@/lib/db/order";
import { scoped } from "@/lib/db/tenant";
import { filterAgentFichaToConfiguredFields, normalizeAgentRules } from "@/lib/agent-config";
import { PROPERTY_FICHA_FIELDS, profilingMessage } from "@/lib/property-profiling";
import { ensurePipelineSchema } from "@/server/leads/pipeline-schema";
import { ensureCatalogFichaSchema } from "@/server/catalog/ficha-schema";
import { moveLeadToStage as moveLeadThroughHistory } from "@/server/leads/stage-history";
import { isAiConfigured } from "@/lib/env";
import { chatJson, resolveAiConfig, type ChatMessage } from "@/lib/ai";
import { isVoiceText, spokenText } from "@/server/voice/notes";
import { publish } from "@/server/events/bus";
import { isWindowOpenFor } from "@/server/inbox/window";
import {
  capabilitiesFor,
  channelLabel,
  supportsOutboundMedia,
} from "@/server/channels/capabilities";
import type { ProductPhotoFile } from "@/server/catalog/images";
import { reactToInbound, SendError, sendText } from "@/server/inbox/send";
import {
  agentActionSchema,
  degradeAction,
  resolveStage,
  type AgentActionType,
} from "@/server/ai/actions";
import { isChannelAiDisabled } from "@/server/ai/channel-policy";
import { formatAgentReply, fitsChannel } from "@/server/ai/reply-format";
import { matchesHandoffIntent, matchPipelineKeywords } from "@/server/ai/handoff";
import { buildAgentSystemPrompt } from "@/server/ai/prompts";
import { renderInventoryResults, searchInventory } from "@/server/ai/inventory";
import { agendaEnabled } from "@/server/agenda/flag";
import { getSettings } from "@/server/agenda/settings";
import { agendaContext, bookSlot, BOOKING_FAILED, offerSlots, type AgendaTurn } from "@/server/agenda/agent";
import { dayIsoInTz, dayLabelInTz, timeInTz } from "@/lib/time/slots";
import { getOffers, mapaDeHuecosParaModelo } from "@/server/agenda/offers";
import { getBusinessSettings } from "@/server/business-settings";
import { TAX_RATE } from "@/lib/business-settings";
import type { QuoteSendTarget } from "@/server/quotes/service";
import { upsertFicha } from "@/server/bot/ficha";

/**
 * TODO silencio se reporta. Un turno que no responde sin dejar rastro es
 * indistinguible de una IA rota: el dueño escribe "no contesta", y auditoría
 * tiene que adivinar entre cinco puertas. El motivo va en el log, no en la
 * interfaz, porque la interfaz no puede saber lo que el turno decidió.
 */
function silentTurn(
  conversationId: string,
  organizationId: string,
  reason: string
): void {
  console.info(
    `[agente] turno sin respuesta (${reason}) en ${conversationId} (org ${organizationId})`
  );
}

/**
 * Ejecuta UN turno del agente ahora (FR-021..FR-025). La cola durable
 * (`queue.ts`) agrupa las ráfagas y garantiza un solo turno por conversación;
 * el Laboratorio lo llama directo.
 */
export async function runAgentTurn(conversationId: string): Promise<void> {
  const db = getDb();
  const convRows = await db
    .select()
    .from(schema.conversation)
    .where(eq(schema.conversation.id, conversationId))
    .limit(1);
  let conversation = convRows[0];
  if (!conversation) return;
  const organizationId = conversation.organizationId;
  // Los mensajes siguen entrando y se guardan; nadie los contesta hasta reactivar.
  if (await isSuspended(organizationId)) {
    silentTurn(conversationId, organizationId, "negocio_suspendido");
    return;
  }

  const aiConfig = await resolveAiConfig(organizationId);
  if (!isAiConfigured(aiConfig.token)) {
    console.warn(
      `[agente] sin OPENROUTER_API_TOKEN en el runtime: los mensajes entran pero nadie responde (org ${organizationId})`
    );
    return;
  }

  const profileRows = await db
    .select()
    .from(schema.agentProfile)
    .where(eq(schema.agentProfile.organizationId, organizationId))
    .limit(1);
  const profile = profileRows[0];
  if (!profile) {
    silentTurn(conversationId, organizationId, "sin_perfil_de_agente");
    return;
  }
  const agentRules = normalizeAgentRules(profile.rules);
  // Ajustes → Agente → Respuesta: canales apagados de raíz. Manda sobre el
  // interruptor del chat: si el canal está apagado, ningún chat responde.
  // Se evalúa ANTES de reactivar el handoff por ventana: si el canal está
  // apagado, limpiar el traspaso dejaba la conversación viéndose "atendida por
  // el bot" cuando en realidad nadie respondía.
  if (
    !conversation.isTest &&
    isChannelAiDisabled(profile.disabledChannels, conversation.channel)
  ) {
    silentTurn(
      conversationId,
      organizationId,
      `canal_apagado:${conversation.channel}`
    );
    return;
  }
  // El toggle global aplica a conversaciones reales; el Laboratorio evalúa el
  // comportamiento configurado aunque el agente aún no esté encendido.
  if (!conversation.isTest && !profile.enabled) {
    console.warn(
      `[agente] el agente está APAGADO en Ajustes → Agente: la conversación ${conversationId} queda sin respuesta (org ${organizationId})`
    );
    return;
  }

  // Un handoff por 'ventana' no debe dejar la conversación muda para siempre:
  // cuando el cliente vuelve a escribir (ventana reabierta) el agente se
  // reactiva solo, en cualquier canal.
  const replyWindowMs = capabilitiesFor(conversation.channel as Channel).windowMs;
  if (
    conversation.handoffAt &&
    conversation.handoffReason === "ventana" &&
    replyWindowMs !== null &&
    isWindowOpenFor(conversation.lastInboundAt, replyWindowMs)
  ) {
    await db
      .update(schema.conversation)
      .set({ handoffAt: null, handoffReason: null, updatedAt: new Date() })
      .where(eq(schema.conversation.id, conversationId));
    conversation = { ...conversation, handoffAt: null, handoffReason: null };
  }

  // Condiciones de silencio: handoff activo o IA apagada en la conversación.
  if (conversation.handoffAt || !conversation.aiEnabled) {
    silentTurn(
      conversationId,
      organizationId,
      conversation.handoffAt
        ? `handoff:${conversation.handoffReason ?? "activo"}`
        : "ia_apagada_en_conversacion"
    );
    return;
  }

  const history = await db
    .select()
    .from(schema.message)
    .where(eq(schema.message.conversationId, conversationId))
    .orderBy(desc(schema.message.createdAt))
    .limit(20);
  history.reverse();
  const lastInbound = [...history].reverse().find((m) => m.direction === "in");
  if (!lastInbound) {
    silentTurn(conversationId, organizationId, "sin_mensaje_entrante");
    return;
  }

  /**
   * «Activo en conversaciones nuevas» (Ajustes → Agente → Respuesta).
   *
   * Apagado, el agente no entra hasta que UNA PERSONA haya hablado la
   * conversación: el dueño quiere saludar él mismo al cliente nuevo y que el bot
   * se sume después. Se busca en toda la conversación, no en la ventana de 20 de
   * arriba —si no, un chat largo abierto por un humano volvería a parecer
   * "nuevo" y el agente se quedaría fuera para siempre.
   */
  if (!conversation.isTest && !profile.activeInNewConversations) {
    const atendida = await db
      .select({ id: schema.message.id })
      .from(schema.message)
      .where(
        and(
          eq(schema.message.conversationId, conversationId),
          eq(schema.message.direction, "out"),
          eq(schema.message.aiGenerated, false)
        )
      )
      .limit(1);
    if (atendida.length === 0) {
      silentTurn(conversationId, organizationId, "conversacion_nueva_para_humano");
      return;
    }
  }

  // Ventana cerrada: no hay mensaje reciente del cliente que responder. NO se
  // hace handoff (eso dejaba la conversación muda para siempre); el agente se
  // activa solo cuando el cliente vuelve a escribir.
  if (!conversation.isTest && (replyWindowMs === null || !isWindowOpenFor(conversation.lastInboundAt, replyWindowMs))) {
    silentTurn(conversationId, organizationId, "ventana_cerrada");
    return;
  }

  // Todo lo que el cliente escribió desde la última respuesta: en una ráfaga
  // ("quiero un asesor" + "gracias") la petición no siempre va al final.
  const lastReplyIndex = history.findLastIndex((m) => m.direction === "out");
  const pendingText = history
    .slice(lastReplyIndex + 1)
    .map((m) => spokenText(m.text))
    .filter(Boolean)
    .join(". ") || spokenText(lastInbound.text);

  // Patrón de respaldo ANTES del LLM (FR-022).
  if (agentRules.handoffOnRequest && pendingText && matchesHandoffIntent(pendingText)) {
    // Primero la marca: si el envío falla, un humano ya la tiene en su bandeja.
    await applyHandoff(conversationId, organizationId, "cliente");
    await deliverReply(conversation, agentPhrase(profile, "handoff"));
    return;
  }

  const kb = await db
    .select()
    .from(schema.kbEntry)
    .where(eq(schema.kbEntry.organizationId, organizationId))
    .orderBy(asc(schema.kbEntry.createdAt));
  const catalog = await db
    .select()
    .from(schema.catalogProduct)
    .where(eq(schema.catalogProduct.organizationId, organizationId))
    .orderBy(asc(schema.catalogProduct.name));
  // Solo un negocio con propiedades necesita saber qué falta preguntar.
  const sellsProperties = catalog.some((product) => product.tipo === "inmueble" && product.available);
  const [contactRow] = sellsProperties
    ? await db.select({ ficha: schema.contact.ficha }).from(schema.contact)
        .where(scoped(schema.contact.organizationId, organizationId, eq(schema.contact.id, conversation.contactId))).limit(1)
    : [];
  const knownFicha = (contactRow?.ficha ?? {}) as Record<string, unknown>;
  const extraFields = sellsProperties ? PROPERTY_FICHA_FIELDS : [];
  await ensureCatalogFichaSchema();
  await ensurePipelineSchema();
  const allStages = await db
    .select({
      id: schema.pipelineStage.id,
      name: schema.pipelineStage.name,
      kind: schema.pipelineStage.kind,
      position: schema.pipelineStage.position,
      pipeline: schema.pipelineStage.pipeline,
    })
    .from(schema.pipelineStage)
    .where(eq(schema.pipelineStage.organizationId, organizationId))
    .orderBy(asc(schema.pipelineStage.position));
  // Las etapas son las del pipeline donde ESTÁ el lead. Ofrecer siempre las de
  // prospectos sacaba de su tablero a los leads de Clientes o de un pipeline
  // propio en cuanto el agente los movía.
  const currentStageId = allStages.length > 0
    ? (await primaryLead(organizationId, conversation.contactId))?.stageId
    : undefined;
  const currentStage = allStages.find((stage) => stage.id === currentStageId) ?? null;
  const stages = allStages.filter(
    (stage) => stage.pipeline === (currentStage?.pipeline ?? "prospectos")
  );
  // El agente solo avanza: un "hola" no regresa a la primera columna una cita
  // agendada, y una venta cerrada o perdida solo la reabre una persona.
  const canAdvanceTo = (stage: (typeof stages)[number]) =>
    !currentStage ||
    (currentStage.kind !== "won" &&
      currentStage.kind !== "lost" &&
      stage.position > currentStage.position);

  // Pipeline keywords: si el mensaje contiene una keyword configurada,
  // mover directamente a la etapa sin pasar por el LLM. Gana la primera regla
  // que de verdad mueve el lead.
  let keywordStageMoved: string | null = null;
  if (agentRules.moveStageOnIntent && pendingText) {
    for (const rule of matchPipelineKeywords(pendingText, profile.pipelineKeywords)) {
      const stage = resolveStage(rule.stage, stages);
      if (!stage || !canAdvanceTo(stage)) continue;
      const moved = await moveLeadToStage(organizationId, conversation.contactId, stage, {
        keyword: rule.keyword,
        canCreate: !conversation.isTest,
      });
      if (!moved) continue;
      keywordStageMoved = stage.name;
      publish(organizationId, {
        type: "conversation.updated",
        data: { conversation: { id: conversationId } },
      });
      break;
    }
  }
  // Cerrar una venta o darla por perdida exige una regla escrita por el dueño:
  // el modelo solo propone etapas abiertas.
  const modelStages = stages.filter((stage) => stage.kind !== "won" && stage.kind !== "lost");

  const agenda = agendaEnabled();

  /**
   * Nombre del negocio y horario. Se leen aquí porque el modelo los necesita
   * para responder "de qué negocio me hablas" y "¿atendéis los sábados?": el
   * dueño los tiene configurados en Datos de Empresa y en Ajustes → Agenda, y
   * hasta ahora ninguna de las dos llegaba al prompt.
   */
  const business = await getBusinessSettings(organizationId);
  const businessHours = agenda
    ? await getSettings(organizationId)
    : null;

  /**
   * El estado de AHORA. Sin la fecha, «mañana a las 3» no significa nada para el
   * modelo; sin los horarios ya ofrecidos y las citas del cliente, no sabe qué
   * puede reservar. Un fallo al leerlos no deja callado al agente.
   */
  const now = new Date();
  const timezone = businessHours?.timezone ?? business.timezone;
  const nowContext = [
    `AHORA es ${dayLabelInTz(now.toISOString(), timezone, now)} (${dayIsoInTz(now, timezone)}), ${timeInTz(now.toISOString(), timezone)}, hora de ${timezone}.`,
  ];
  const knownFacts = extraFields
    .filter((field) => String(knownFicha[field.key] ?? "").trim())
    .map((field) => `${field.key}: ${String(knownFicha[field.key]).slice(0, 120)}`);
  if (knownFacts.length) nowContext.push(`DATOS QUE YA TIENES DE ESTE CLIENTE (no los vuelvas a preguntar): ${knownFacts.join(" · ")}`);
  // Al cliente solo se le manda el total: el modelo necesita saber qué llevaba la
  // cotización para sumarle algo o aclararla. Se busca solo si en el chat hubo una.
  if (agentRules.sendProductQuotes && history.some((m) => m.direction === "out" && /COT-\d+/.test(m.text ?? ""))) {
    const { latestSharedQuote, quoteDetailText } = await import("@/server/quotes/service");
    const last = await latestSharedQuote(organizationId, conversation.contactId);
    if (last) nowContext.push(`ÚLTIMA COTIZACIÓN QUE SE LE COMPARTIÓ (si pide agregar algo, haz una nueva con todo):\n${await quoteDetailText(organizationId, last.id)}`);
  }
  if (agenda) {
    try {
      nowContext.push(await agendaContext(organizationId, conversationId, timezone, now));
      const offered = mapaDeHuecosParaModelo(await getOffers(organizationId, conversationId), timezone, now);
      if (offered) nowContext.push(offered);
    } catch (err) {
      console.error(`[agente] no se pudo leer la agenda para el turno: ${err}`);
    }
  }

  const messages: ChatMessage[] = [
    {
      role: "system",
      content: buildAgentSystemPrompt({
        profile,
        kb,
        catalog,
        stages: modelStages,
        agenda,
        businessHours,
        businessName: business.companyName,
        channel: conversation.channel as Channel,
        chargeTax: business.chargeTax,
        voiceNotes: history.some((m) => m.direction === "in" && isVoiceText(m.text)),
      }),
    },
    ...history
      .filter((m) => m.text)
      .map((m) => ({
        role: m.direction === "in" ? ("user" as const) : ("assistant" as const),
        content: m.text!,
      })),
    /**
     * Va AL FINAL, después del historial: es el estado de AHORA, y ponerlo
     * antes lo dejaría enterrado bajo la conversación en cuanto esta crezca.
     */
    { role: "system" as const, content: nowContext.join("\n\n") },
    ...(keywordStageMoved
      ? [{
          role: "system" as const,
          content: `NOTA DEL SISTEMA: el lead ya fue movido silenciosamente a la etapa "${keywordStageMoved}" por una keyword configurada. No anuncies el movimiento ni uses una frase fija; continúa atendiendo el mensaje del cliente y responde según el contexto.`,
        }]
      : []),
  ];

  // La reacción va ANTES de pensar la respuesta: es la señal de "ya te leí".
  // Decorativa: si el canal no admite reacciones, el turno sigue igual.
  if (profile.reactWithEmoji && !conversation.isTest) {
    await reactToInbound({
      conversationId,
      organizationId,
      messageId: lastInbound.waMessageId ?? lastInbound.providerMessageId,
      emoji: "👍",
    });
  }

  /**
   * Consulta de inventario en dos fases: el modelo pide una búsqueda, el
   * servidor la ejecuta contra el catálogo y el modelo recibe los resultados
   * para decidir con IDs reales. Sin este paso, un catálogo grande o acotado
   * empuja al modelo a inventar IDs. Máximo dos búsquedas por turno.
   */
  const MAX_INVENTORY_SEARCHES = 2;
  let result = await chatJson(agentActionSchema(agenda), messages, {
    organizationId, source: "bandeja",
  });
  let action: AgentActionType | null = null;
  for (
    let searches = 0;
    result.ok && result.data.action === "search_inventory";
  ) {
    if (!agentRules.sendProductQuotes || searches >= MAX_INVENTORY_SEARCHES) {
      action = degradeAction(result.data);
      break;
    }
    searches += 1;
    const query = result.data.query;
    const hits = await searchInventory(organizationId, query);
    messages.push({
      role: "system",
      content: [
        `RESULTADOS DE INVENTARIO para "${query}":`,
        renderInventoryResults(hits),
        hits.length > 0
          ? "Usa el ID exacto del producto que corresponda. Si ninguno coincide, dilo o pide más detalles; no inventes productos, precios ni existencias."
          : "No hay coincidencias. No inventes productos: pide más detalles u ofrece solo lo que sí aparece en el catálogo.",
      ].join("\n"),
    });
    result = await chatJson(agentActionSchema(agenda), messages, {
      organizationId, source: "bandeja",
    });
  }
  if (!action) {
    if (!result.ok) {
      if (result.error === "not_configured") {
        // Falta clave o modelo: el turno muere sin llamada al proveedor. Es lo
        // único que deja muda a UNA organización con el resto funcionando, y
        // sin este log nadie lo ve.
        console.warn(
          `[agente] IA sin configurar para esta organización (${result.detail}): el turno no responde (org ${organizationId})`
        );
        return;
      }
      console.error(`[agente] fallo del proveedor (raw): ${result.detail}`);
      /**
       * Escalar (FR-022) solo cuando un humano DEBE intervenir:
       * - `invalid_output`: el modelo devolvió basura repetidamente en ESTA
       *   conversación (se reintentó y no hubo forma).
       * - Error de autenticación/config del proveedor (401/403): alguien tiene
       *   que arreglar la configuración.
       *
       * Un 5xx transitorio, timeout o rate limit NO apaga el agente: antes
       * fijaba `handoffAt` en TODAS las conversaciones activas de la org de
       * golpe y nada lo limpiaba solo. Un hipo del proveedor nunca tumba el
       * turno: falla este turno, se loguea, y el siguiente mensaje reintenta.
       */
      const esErrorDeConfig =
        /\b(401|403|unauthorized|forbidden|invalid.?api.?key)\b/i.test(result.detail);
      if (result.error === "invalid_output" || esErrorDeConfig) {
        await applyHandoff(conversationId, organizationId, "error");
      }
      throw new Error(result.detail || "El proveedor de IA no pudo completar el turno");
    }
    action = result.data;
  }

  // El servidor hace cumplir las preferencias aunque el modelo devuelva una
  // acción desactivada por configuración.
  if (!agentRules.sendProductQuotes && (action.action === "send_quote" || action.action === "create_quote" || action.action === "quote_details")) {
    action = action.reply ? { action: "reply", text: action.reply } : { action: "none" };
  }
  if (!agentRules.moveStageOnIntent && action.action === "move_stage") {
    action = degradeAction(action);
  }
  if (!agentRules.captureLeadData && action.action === "update_lead" && action.ficha) {
    action = { ...action, ficha: undefined };
  }

  // 015 — Agenda. Un fallo del motor no tumba el turno: se le dice al cliente
  // que se le confirmará. Quedarse callado es peor que no agendar.
  if (action.action === "offer_slots" || action.action === "book_slot") {
    if (!agenda) {
      action = degradeAction(action);
    } else {
      let turn: AgendaTurn;
      try {
        turn =
          action.action === "offer_slots"
            ? await offerSlots({
                organizationId,
                conversationId,
                date: action.date,
                time: action.time,
                intro: action.reply,
              })
            : await bookSlot({
                organizationId,
                conversationId,
                date: action.date,
                time: action.time,
                title: action.title,
                reschedule: action.reschedule ?? false,
                confirmation: action.reply,
              });
      } catch (err) {
        console.error(`[agente] el motor de agenda falló: ${err}`);
        // Jamás la frase del modelo: diría «¡Listo, te agendé!» sin haber cita.
        turn = { ok: false, text: BOOKING_FAILED };
      }
      await deliverReply(conversation, turn.text);
      if (turn.ok) {
        publish(organizationId, {
          type: "conversation.updated",
          data: { conversation: { id: conversationId } },
        });
      }
      return;
    }
  }

  if (action.action === "move_stage") {
    const stage = resolveStage(action.stage, modelStages);
    if (!stage) {
      action = degradeAction(action);
    } else {
      if (canAdvanceTo(stage) && !keywordStageMoved) {
        await moveLeadToStage(organizationId, conversation.contactId, stage, {
          canCreate: !conversation.isTest,
        });
        publish(organizationId, {
          type: "conversation.updated",
          data: { conversation: { id: conversationId } },
        });
      }
      // El seguimiento automático de etapa no vive aquí: lo decide la regla
      // con su propio trigger (`stage_change`, ver `automation-events.ts`), y
      // este gancho exigía el nombre literal "Cotizado", que ninguna etapa
      // tenía — por eso nunca disparó nada.

      if (action.reply) {
        await deliverReply(conversation, action.reply);
      }
      return;
    }
  }

  switch (action.action) {
    case "none": {
      /**
       * El modelo calla ante mensajes sueltos ("Prueba 1", "hola" repetido) y el
       * cliente se queda sin ninguna señal: quien prueba su propio negocio lee
       * "la IA no contesta" — y con razón, porque no hay ni un rastro del
       * silencio. Si el último mensaje entrante todavía no tiene una respuesta,
       * el saludo del negocio cubre el turno; si ya fue atendido, se respeta el
       * `none`.
       */
      silentTurn(conversationId, organizationId, "modelo_eligio_no_responder");
      if (conversation.isTest) return;
      const [atendida] = await db
        .select({ id: schema.message.id })
        .from(schema.message)
        .where(
          and(
            eq(schema.message.conversationId, conversationId),
            eq(schema.message.direction, "out"),
            ne(schema.message.status, "failed"),
            // Una foto o respuesta vieja no atiende el mensaje entrante actual.
            // El turno debe responder mientras no exista salida posterior a él.
            gt(schema.message.createdAt, lastInbound.createdAt)
          )
        )
        .limit(1);
      if (atendida) return;
      await deliverReply(
        conversation,
        profile.greeting?.trim() || agentPhrase(profile, "greeting")
      );
      return;
    }
    case "reply":
      await deliverReply(conversation, action.text);
      return;
    case "update_lead": {
      await appendLeadNote(organizationId, conversation.contactId, action.note);
      const ficha = action.ficha && agentRules.captureLeadData
        ? filterAgentFichaToConfiguredFields(action.ficha, profile.fichaFields, extraFields)
        : {};
      if (Object.keys(ficha).length > 0) {
        await upsertFicha({
          organizationId,
          contactId: conversation.contactId,
          ficha,
        });
      }
      if (action.reply) await deliverReply(conversation, action.reply);
      return;
    }
    case "send_quote": {
      const told = action.ficha && agentRules.captureLeadData
        ? filterAgentFichaToConfiguredFields(action.ficha, profile.fichaFields, extraFields)
        : {};
      if (Object.keys(told).length > 0) {
        await upsertFicha({ organizationId, contactId: conversation.contactId, ficha: told });
      }
      // El cliente puede preguntar por varios productos en el mismo mensaje.
      // Cada ficha sale como MENSAJE APARTE: el tope de bytes es por mensaje
      // (`capabilities.ts`) y dos fichas juntas caben mal en Instagram.
      const requested = action.item_ids?.length
        ? action.item_ids
        : action.item_id
          ? [action.item_id]
          : [];
      // IDs repetidos no duplican fichas, y el ORDER de `inArray` no es el del
      // cliente: se recorre `ids`, no `rows`, para que la ficha siga el orden
      // en que se pidió.
      const ids = [...new Set(requested.map((id) => id.trim()).filter(Boolean))];
      if (ids.length === 0) {
        await deliverReply(
          conversation,
          action.reply ?? "Dime qué producto te interesa y te paso su ficha."
        );
        return;
      }

      const products = await getDb()
        .select()
        .from(schema.catalogProduct)
        .where(
          scoped(
            schema.catalogProduct.organizationId,
            organizationId,
            inArray(schema.catalogProduct.id, ids),
            eq(schema.catalogProduct.available, true)
          )
        );
      const byId = new Map(products.map((product) => [product.id, product]));
      const { renderProductCard } = await import("@/server/ai/product-card");

      const missing = ids.length - byId.size;
      const fichas = [
        ...ids
          .map((id) => byId.get(id))
          .filter((product): product is (typeof products)[number] => product !== undefined)
          .map((product) => ({ text: renderProductCard(product), productId: product.id })),
        ...(missing > 0
          ? [
              {
                text: byId.size > 0
                  ? `De lo que me pides, ${missing === 1 ? "hay un producto que no encuentro" : "hay varios productos que no encuentro"} en el catálogo. ¿Me confirmas el nombre?`
                  : "No pude encontrar ese producto en el catálogo.",
                productId: null,
              },
            ]
          : []),
      ];

      // Con una sola ficha, `reply` viaja pegada a ella: así siempre se envió y
      // el chat no se parte en bocados. Con varias, cada una es su mensaje.
      const unica = fichas.length === 1 ? fichas[0] : undefined;
      const texts: { text: string; productId: string | null }[] =
        unica && action.reply
          ? [{ text: `${action.reply}\n\n${unica.text}`, productId: unica.productId }]
          : [
              ...(action.reply ? [{ text: action.reply, productId: null }] : []),
              ...fichas,
            ];

      const shown = texts
        .map((entry) => entry.productId)
        .filter((id): id is string => id !== null);
      const photos = await photosForFichas(conversation, shown);
      for (const entry of texts) {
        await deliverReply(conversation, entry.text);
        const photo = entry.productId ? photos[entry.productId] : undefined;
        if (photo) await deliverPhoto(conversation, photo);
      }

      // Se mandaron propiedades: el último mensaje pregunta lo que falta para
      // atender bien a esa persona. Lo escribe el modelo en el idioma del chat; si
      // lo olvidó, sale el del sistema.
      const properties = products.filter((product) => product.tipo === "inmueble");
      if (properties.length > 0) {
        const spanish = !["en", "pt", "fr"].includes(profile.responseLanguage ?? "auto");
        const question = action.question?.trim()
          || (spanish ? profilingMessage({ ...knownFicha, ...told }, properties, history.filter((m) => m.direction === "out").map((m) => m.text ?? "")) : "");
        if (question) await deliverReply(conversation, question);
      }
      return;
    }
    case "create_quote": {
      const requested = action.items?.length
        ? action.items
        : action.item_id
          ? [{ item_id: action.item_id, quantity: action.quantity }]
          : [];
      if (requested.length === 0) {
        await deliverReply(
          conversation,
          action.reply ?? "Necesito saber qué producto quieres cotizar. ¿Me dices cuál?"
        );
        return;
      }

      // Varias líneas del mismo producto se suman: el stock se valida contra la
      // cantidad total, no contra cada línea por separado.
      const quantities = new Map<string, number>();
      for (const line of requested) {
        quantities.set(line.item_id, (quantities.get(line.item_id) ?? 0) + (line.quantity ?? 1));
      }
      const ids = [...quantities.keys()];
      const products = await getDb()
        .select()
        .from(schema.catalogProduct)
        .where(
          scoped(
            schema.catalogProduct.organizationId,
            organizationId,
            inArray(schema.catalogProduct.id, ids)
          )
        );
      const byId = new Map(products.map((product) => [product.id, product]));

      if (ids.some((id) => !byId.get(id))) {
        await deliverReply(
          conversation,
          "No encontré en el catálogo el producto que quieres cotizar. ¿Me confirmas el nombre exacto?"
        );
        return;
      }
      const unavailable = ids.filter((id) => !byId.get(id)!.available);
      if (unavailable.length > 0) {
        const names = unavailable.map((id) => `"${byId.get(id)!.name}"`).join(", ");
        await deliverReply(
          conversation,
          `No puedo cotizar ${names} porque ${unavailable.length === 1 ? "ya no está disponible" : "ya no están disponibles"}. ¿Quieres que busque una alternativa?`
        );
        return;
      }
      if (ids.some((id) => byId.get(id)!.currency !== "MXN")) {
        await deliverReply(conversation, "No puedo generar una cotización formal para ese producto porque su moneda no es MXN. Un asesor puede ayudarte con el tipo de cambio.");
        return;
      }
      if (conversation.isTest) {
        await deliverReply(conversation, "En una conversación real prepararía y enviaría la cotización formal desde el sistema de cotizaciones.");
        return;
      }
      const quoteChannel = conversation.channel === "whatsapp" || conversation.channel === "instagram" || conversation.channel === "messenger"
        ? conversation.channel
        : null;
      if (!quoteChannel) {
        await deliverReply(conversation, "Puedo enviar cotizaciones formales por WhatsApp, Instagram o Messenger. Un asesor puede continuar contigo por uno de esos canales.");
        return;
      }

      // Inventario antes de crear: el servicio también valida, pero aquí el
      // cliente recibe una respuesta conversacional en vez de un error.
      const shortages = ids
        .map((id) => {
          const product = byId.get(id)!;
          return { product, quantity: quantities.get(id)!, stock: product.stock };
        })
        .filter((entry): entry is { product: (typeof products)[number]; quantity: number; stock: number } =>
          entry.stock !== null && entry.quantity > entry.stock
        );
      if (shortages.length === 1) {
        const { product, stock } = shortages[0]!;
        await deliverReply(
          conversation,
          stock <= 0
            ? `El producto "${product.name}" está agotado por el momento. ¿Quieres que te avise cuando vuelva o prefieres ver alternativas?`
            : `Del producto "${product.name}" solo quedan ${stock} pieza${stock === 1 ? "" : "s"}. ¿Genero la cotización con esa cantidad?`
        );
        return;
      }
      if (shortages.length > 1) {
        const detail = shortages
          .map(({ product, quantity, stock }) =>
            stock <= 0
              ? `"${product.name}" está agotado`
              : `de "${product.name}" solo quedan ${stock} pieza${stock === 1 ? "" : "s"} (pediste ${quantity})`
          )
          .join("; ");
        await deliverReply(conversation, `No puedo cotizar todo lo pedido: ${detail}. ¿Ajusto la cotización a lo disponible?`);
        return;
      }

      const { createQuote, getQuote, sendQuote } = await import("@/server/quotes/service");
      try {
        const quoteId = await createQuote(organizationId, {
          contactId: conversation.contactId,
          items: ids.map((id) => {
            const product = byId.get(id)!;
            return {
              productId: product.id,
              name: product.name,
              description: product.shortDescription ?? undefined,
              quantity: quantities.get(id)!,
              unitPrice: product.price,
            };
          }),
          taxRate: action.iva === undefined ? undefined : action.iva ? TAX_RATE : 0,
        }, undefined, { agentSourceMessageId: lastInbound.id });
        const quote = await getQuote(organizationId, quoteId);
        if (!quote) throw new Error("La cotización no quedó disponible después de crearla");

        const total = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(quote.total / 100);
        const tax = quote.taxAmount > 0 ? ", IVA incluido" : action.iva === false ? ", sin IVA" : "";
        const sendsFile = capabilitiesFor(quoteChannel).outboundMedia;
        const summary = quote.status === "draft"
          ? `Tu cotización ${quote.quoteNumber} es por ${total} MXN${tax}. ${sendsFile ? "En el archivo viene el detalle." : "Si quieres ver el detalle, dímelo y te lo mando."}`
          : `Ya te había compartido la cotización ${quote.quoteNumber} por ${total} MXN${tax}. ¿Te ayudo con algo más de ella?`;
        // Un solo mensaje para el cliente. Donde se puede mandar el PDF, va antes.
        const tellCustomer = () => deliverReply(conversation, action.reply ? `${action.reply}\n\n${summary}` : summary);
        const target: QuoteSendTarget = { channel: quoteChannel, conversationId: conversation.id };
        if (quote.status === "draft") {
          if (!sendsFile) {
            await sendQuote(organizationId, quoteId, target, { chatMessage: tellCustomer });
            return;
          }
          await sendQuote(organizationId, quoteId, target);
        }
        await tellCustomer();
      } catch (error) {
        console.error(`[agente] no se pudo enviar la cotización: ${error}`);
        await deliverReply(conversation, "No pude completar el envío de la cotización desde este chat. Un asesor puede retomarla desde el cotizador.");
      }
      return;
    }
    case "quote_details": {
      const { latestSharedQuote, quoteDetailText } = await import("@/server/quotes/service");
      const last = await latestSharedQuote(organizationId, conversation.contactId);
      const detail = last
        ? await quoteDetailText(organizationId, last.id)
        : "Todavía no te he compartido una cotización. ¿Qué te gustaría cotizar?";
      await deliverReply(conversation, last && action.reply ? `${action.reply}\n\n${detail}` : detail);
      return;
    }
    case "handoff": {
      // `handoffOnRequest` off no le quita al cliente el derecho a un humano:
      // apaga el atajo por patrón y su línea en el prompt, pero si el modelo
      // decide escalar porque el cliente lo pidió, aquí se acata.
      // `farewell` es opcional en el esquema del modelo; sin respaldo el cliente
      // se quedaba mudo mientras la conversación pasaba a un humano.
      await deliverReply(
        conversation,
        action.farewell?.trim() || agentPhrase(profile, "handoff")
      );
      await applyHandoff(conversationId, organizationId, "modelo");
      return;
    }
  }
}

type Conversation = typeof schema.conversation.$inferSelect;
type AgentProfileRow = typeof schema.agentProfile.$inferSelect;

/** Frases que el sistema dice por el agente cuando el modelo no escribe ninguna. */
const AGENT_PHRASES = {
  greeting: {
    es: "¡Hola! Gracias por escribir. ¿En qué te puedo ayudar?",
    en: "Hi! Thanks for your message. How can I help you?",
    pt: "Olá! Obrigado pela mensagem. Como posso ajudar?",
    fr: "Bonjour ! Merci pour votre message. Comment puis-je vous aider ?",
  },
  handoff: {
    es: "Te paso con una persona de nuestro equipo para continuar tu atención por aquí.",
    en: "I'm passing you to someone on our team, who will continue helping you here.",
    pt: "Vou passar você para uma pessoa da nossa equipe, que continuará o atendimento por aqui.",
    fr: "Je vous mets en relation avec une personne de notre équipe, qui prendra la suite ici.",
  },
} as const;

/** En el idioma fijado en Ajustes; en automático, el de respaldo. */
function agentPhrase(profile: AgentProfileRow, key: keyof typeof AGENT_PHRASES): string {
  const phrases: Record<string, string> = AGENT_PHRASES[key];
  return phrases[profile.responseLanguage] ?? phrases[profile.fallbackLanguage] ?? AGENT_PHRASES[key].es;
}

/** Entrega la respuesta: envío real o persistencia sandbox (is_test). */
async function deliverReply(
  conversation: Conversation,
  text: string
): Promise<void> {
  // Un solo embudo de formato: el prompt pide renglones, aquí se cumple. Se
  // aplica también al sandbox para que el Laboratorio vea el texto real.
  const channel = conversation.channel as Channel;
  const formatted = fitsChannel(
    formatAgentReply(text, channel).trim(),
    channel
  ).trim();
  if (!formatted) {
    silentTurn(conversation.id, conversation.organizationId, "respuesta_vacia");
    return;
  }
  if (conversation.isTest) {
    await persistTestOutbound(conversation, formatted);
    return;
  }
  try {
    await sendText({
      conversationId: conversation.id,
      organizationId: conversation.organizationId,
      text: formatted,
      aiGenerated: true,
    });
  } catch (err) {
    if (err instanceof SendError && err.code === "window_closed") {
      await applyHandoff(conversation.id, conversation.organizationId, "ventana");
      return;
    }
    throw err;
  }
}

/**
 * Fotos de las fichas de producto, con cada omisión explicada en el log.
 *
 * La foto es un extra: si el canal no la admite, el Laboratorio está de por
 * medio o el archivo ya no está en disco, la ficha sale sola y el turno sigue.
 * El motivo se escribe porque «en Instagram no me llega la foto» se ve desde
 * fuera exactamente igual que un bug, y el log es lo único que lo distingue.
 */
async function photosForFichas(
  conversation: Conversation,
  productIds: string[]
): Promise<Record<string, ProductPhotoFile>> {
  if (productIds.length === 0) return {};
  if (conversation.isTest) {
    noteFichasWithoutPhotos(conversation.id, "el Laboratorio solo persiste texto, nunca envía");
    return {};
  }
  if (!supportsOutboundMedia(conversation.channel)) {
    noteFichasWithoutPhotos(
      conversation.id,
      `${channelLabel(conversation.channel)} no admite adjuntos salientes`
    );
    return {};
  }
  const { primaryImageFilesForChat } = await import("@/server/catalog/images");
  try {
    const { files, unreadable } = await primaryImageFilesForChat(
      conversation.organizationId,
      productIds
    );
    for (const productId of unreadable) {
      console.warn(
        `[agente] ficha sin foto (${productId}): su archivo ya no está en disco (org ${conversation.organizationId})`
      );
    }
    return files;
  } catch (err) {
    // Leer la foto no puede costar la ficha: la BD puede estar caída justo aquí
    // y el texto ya está listo para salir.
    console.error(`[agente] no se pudieron leer las fotos en ${conversation.id}:`, err);
    return {};
  }
}

function noteFichasWithoutPhotos(conversationId: string, reason: string): void {
  console.info(`[agente] fichas sin foto (${reason}) en ${conversationId}`);
}

/**
 * Manda la foto de la ficha.
 *
 * Nunca lanza: el texto ya se entregó y un adjunto perdido no debe volver el
 * turno contra el cliente ni provocar un handoff.
 */
async function deliverPhoto(conversation: Conversation, photo: ProductPhotoFile): Promise<void> {
  try {
    const { sendMediaMessage } = await import("@/server/inbox/send");
    await sendMediaMessage({
      conversationId: conversation.id,
      organizationId: conversation.organizationId,
      file: photo,
    });
  } catch (err) {
    console.error(
      `[agente] no se pudo mandar la foto en ${conversation.id}:`,
      err
    );
  }
}

/** Mensaje saliente del sandbox: se persiste, JAMÁS toca la API (FR-031). */
async function persistTestOutbound(
  conversation: Conversation,
  text: string
): Promise<void> {
  const db = getDb();
  await db.insert(schema.message).values({
    id: newId("message"),
    organizationId: conversation.organizationId,
    conversationId: conversation.id,
    direction: "out",
    type: "text",
    text,
    status: "sent",
    aiGenerated: true,
    origin: "ai",
  });
  await db
    .update(schema.conversation)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(eq(schema.conversation.id, conversation.id));
}

export async function applyHandoff(
  conversationId: string,
  organizationId: string,
  reason: "cliente" | "modelo" | "error" | "ventana"
): Promise<void> {
  const db = getDb();
  await db
    .update(schema.conversation)
    .set({ handoffAt: new Date(), handoffReason: reason, updatedAt: new Date() })
    .where(eq(schema.conversation.id, conversationId));
  publish(organizationId, {
    type: "conversation.updated",
    data: {
      conversation: { id: conversationId, handoffReason: reason },
    },
  });
  void recordEvent({ organizationId, type: "conversation.handoff", subject: { type: "conversation", id: conversationId }, data: { reason }, actorUserId: null });
}

async function primaryLead(organizationId: string, contactId: string) {
  const rows = await getDb()
    .select({ id: schema.lead.id, stageId: schema.lead.stageId })
    .from(schema.lead)
    .where(
      scoped(
        schema.lead.organizationId,
        organizationId,
        eq(schema.lead.contactId, contactId),
        isNull(schema.lead.archivedAt)
      )
    )
    .orderBy(desc(schema.lead.isPrimary), descNullsLast(schema.lead.lastActivityAt))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Escribir no mete a nadie al Pipeline, pero una regla que manda mover sí: sin
 * esto, las palabras clave no hacían nada con ningún contacto nuevo. Si alguien
 * del equipo ya quitó su tarjeta del tablero, se respeta.
 */
async function openLead(organizationId: string, contactId: string) {
  const [removed] = await getDb()
    .select({ id: schema.lead.id })
    .from(schema.lead)
    .where(scoped(schema.lead.organizationId, organizationId, eq(schema.lead.contactId, contactId)))
    .limit(1);
  if (removed) return null;
  const { createLeadForContact } = await import("@/server/inbox/lead-activity");
  const created = await createLeadForContact({
    organizationId,
    contactId,
    source: "bot",
    at: new Date(),
  });
  return created && !("blocked" in created) ? created : null;
}

/** Devuelve si el lead quedó en la etapa: la puerta puede rechazar el movimiento. */
async function moveLeadToStage(
  organizationId: string,
  contactId: string,
  stage: { id: string; kind: string },
  { keyword, canCreate }: { keyword?: string; canCreate: boolean }
): Promise<boolean> {
  const lead = await primaryLead(organizationId, contactId)
    ?? (canCreate && stage.kind !== "lost" ? await openLead(organizationId, contactId) : null);
  if (!lead) return false;

  // Por la puerta única: el agente mueve tarjetas igual que el dueño, y su
  // movimiento tiene que quedar en la bitácora o el embudo mentirá sobre
  // quién hizo avanzar cada lead.
  const result = await moveLeadThroughHistory({
    organizationId,
    leadId: lead.id,
    toStageId: stage.id,
    source: "bot",
    extra: { lastActivityAt: new Date() },
    // A una etapa perdida solo se llega por una regla del dueño, y el motivo
    // registrado es exactamente ese: qué frase la activó.
    ...(stage.kind === "lost" && keyword
      ? { lossReason: "otro" as const, lossNote: `Palabra clave del agente: "${keyword}"` }
      : {}),
  });
  return result.ok;
}

async function appendLeadNote(
  organizationId: string,
  contactId: string,
  note: string
): Promise<void> {
  const db = getDb();
  await db.transaction(async (tx) => {
    const updated = await tx
      .update(schema.contact)
      .set({
        notes: note,
        updatedAt: new Date(),
      })
      .where(
        scoped(
          schema.contact.organizationId,
          organizationId,
          eq(schema.contact.id, contactId)
        )
      )
      .returning({ id: schema.contact.id });
    if (!updated[0]) return;
    await tx.insert(schema.contactNote).values({
      id: newId("contactNote"),
      organizationId,
      contactId,
      body: note,
      source: "ai",
    });
  });
}
