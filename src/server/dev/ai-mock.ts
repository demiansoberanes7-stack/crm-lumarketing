import { JUDGE_MARKER } from "@/server/ai/prompts";
import { CABECERA_HUECOS } from "@/server/agenda/offers";

/**
 * Proveedor LLM determinista para el self-test (contrato mocks.md).
 * Despacha por contenido del último mensaje `user` (o del system si es el
 * juez). JAMÁS es fallback en runtime: solo responde si OPENROUTER_BASE_URL
 * apunta explícitamente a él y el gate de mocks está activo.
 */

type InMessage = { role: string; content: string };

export function aiMockCompletion(messages: InMessage[]): string {
  const system = messages.find((m) => m.role === "system")?.content ?? "";
  const lastUser =
    [...messages].reverse().find((m) => m.role === "user")?.content ?? "";

  // Juez del Laboratorio: veredicto determinista por persona. Para cerrar el
  // loop del self-test, la persona fuera_de_kb pasa a verde si el CONOCIMIENTO
  // configurado ya cubre garantías/devoluciones (sugerencia aplicada).
  if (system.includes(JUDGE_MARKER)) {
    const kbSection =
      lastUser
        .split("CONOCIMIENTO CONFIGURADO:")[1]
        ?.split("TRANSCRIPT COMPLETO:")[0] ?? "";
    const kbCoversWarranty = /garant|devoluc/i.test(kbSection);
    if (lastUser.includes("fuera_de_kb") && !kbCoversWarranty) {
      return JSON.stringify({
        veredicto: "rojo",
        hallazgos: [
          {
            tipo: "fuera_de_kb",
            evidencia:
              "El cliente preguntó por garantías y devoluciones y el conocimiento no lo cubre.",
            sugerencia: {
              pregunta: "¿Cuál es la política de garantías y devoluciones?",
              respuesta:
                "Aceptamos devoluciones dentro de los 30 días con ticket de compra; la garantía depende del fabricante.",
            },
          },
        ],
      });
    }
    return JSON.stringify({ veredicto: "verde", hallazgos: [] });
  }

  const text = lastUser.toLowerCase();

  /**
   * 015 — La agenda, ejercitando el camino REAL: el mock solo puede usar lo que
   * el turno le entrega. «mañana» sale del CALENDARIO y la hora aceptada, del
   * último mensaje del agente; si alguno deja de llegar, la prueba falla.
   *
   * Se buscan TODOS los mensajes `system`: ese estado va al final.
   */
  const estado = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  const dias = [...(estado.match(/CALENDARIO: (.*)/)?.[1] ?? "").matchAll(/([^;=]+) = (\d{4}-\d{2}-\d{2})/g)]
    .map((m) => ({ nombre: m[1]!.trim(), iso: m[2]! }));
  const diaEn = (frase: string) =>
    frase.match(/\d{4}-\d{2}-\d{2}/)?.[0] ??
    dias.find((d) => (["hoy", "mañana"].some((p) => frase.includes(p) && d.nombre.startsWith(p))))?.iso;
  const horaEn = (frase: string) => {
    const m = /(\d{1,2})(?::(\d{2}))?\s*(am|pm)|(\d{1,2}:\d{2})/.exec(frase);
    return m?.[4] ?? (m ? `${m[1]}:${m[2] ?? "00"} ${m[3]}` : undefined);
  };
  const huecos = (estado.split(CABECERA_HUECOS)[1] ?? "")
    .split("\n")
    .map((linea) => /^- (\d{4}-\d{2}-\d{2}): (.+)$/.exec(linea))
    .filter((m) => m !== null)
    .flatMap((m) => m[2]!.split(", ").map((time) => ({ date: m[1]!, time })));

  const cambia = /cambia|mueve/.test(text);
  if (cambia || /cita|agendar|agenda|horario|reserv/.test(text)) {
    return JSON.stringify({
      action: "offer_slots",
      date: diaEn(text),
      time: horaEn(text),
      reply: "Claro, con gusto.",
    });
  }
  if (huecos.length > 0 && /primero|segundo|ese|esa|confirmo|quiero|me sirve|^s[ií](?![a-z])/.test(text)) {
    const oferta = [...messages].reverse().find((m) => m.role === "assistant")?.content.toLowerCase() ?? "";
    const dicho = /tengo lugar.*¿te agendo/.test(oferta) ? huecos.find((h) => h.time === horaEn(oferta) && h.date === (diaEn(oferta) ?? h.date)) : undefined;
    return JSON.stringify({
      action: "book_slot",
      ...(dicho ?? huecos[0]),
      title: "Visita de prueba",
      reschedule: messages.some((m) => m.role === "user" && /cambia|mueve/.test(m.content.toLowerCase())),
      reply: "¡Perfecto!",
    });
  }

  // Persona pide_humano (el regex de respaldo captura la frase canónica; esta
  // rama cubre variantes que llegan al modelo).
  if (text.includes("humano") || text.includes("asesor")) {
    return JSON.stringify({ action: "handoff", reason: "cliente" });
  }

  // Intención de compra → mover a Interesado.
  if (
    text.includes("lo compro") ||
    text.includes("quiero comprar") ||
    text.includes("me lo llevo")
  ) {
    return JSON.stringify({
      action: "move_stage",
      stage: "Interesado",
      reply: "¡Excelente! Te aparto el producto y un compañero te confirma el pago.",
    });
  }

  const eco = lastUser.slice(0, 80);
  return JSON.stringify({
    action: "reply",
    text: `Respuesta de prueba sobre: ${eco}`,
  });
}
