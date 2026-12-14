/**
 * Comprobación extremo a extremo: inbound de WhatsApp simulado → configuración
 * real del perfil → cola durable → LLM mock OpenRouter-compatible → respuesta
 * IA visible en Bandeja y recibida por el mock del canal.
 *
 * Ejecutar solo contra la app local de docker-compose.test.yml, con:
 * OPENROUTER_API_TOKEN de prueba, OPENROUTER_MODEL y OPENROUTER_BASE_URL apuntando
 * a /api/dev/ai-mock, WA_MOCK_ENABLED=true y DATABASE_URL a zorro_test.
 */
const BASE = process.env.APP_BASE_URL ?? "http://localhost:3101";
const host = new URL(BASE).hostname;
if (!new Set(["localhost", "127.0.0.1", "::1"]).has(host)) {
  throw new Error("e2e-agent-inbox solo puede ejecutarse contra localhost");
}

const email = "e2e@zorro.test";
const password = "password-e2e-123";
const phoneNumberId = `PN-AI-${Date.now().toString(36)}`;
const suffix = Math.random().toString(36).slice(2, 8);
const contactName = `Prueba IA ${suffix}`;
const inboundText = `Necesito información del servicio ${suffix}`;
let cookie = "";

async function api(path, options = {}) {
  const response = await fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      origin: BASE,
      "content-type": "application/json",
      ...(cookie ? { cookie } : {}),
      ...(options.headers ?? {}),
    },
  });
  const cookies = response.headers.getSetCookie?.() ?? [];
  if (cookies.length) cookie = cookies.map((value) => value.split(";")[0]).join("; ");
  let body = null;
  try { body = await response.clone().json(); } catch {}
  return { response, body };
}

function assert(condition, message, detail = "") {
  if (!condition) throw new Error(`${message}${detail ? `: ${detail}` : ""}`);
  console.log(`✓ ${message}`);
}

const waitFor = async (predicate, timeoutMs = 30_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return null;
};

let auth = await api("/api/auth/sign-up/email", {
  method: "POST",
  body: JSON.stringify({ email, password, name: "Operador E2E IA" }),
});
if (!auth.response.ok) {
  auth = await api("/api/auth/sign-in/email", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}
assert(
  auth.response.ok,
  "sesión local autenticada",
  auth.body?.error?.message ?? `HTTP ${auth.response.status} (${auth.response.headers.get("content-type") ?? "sin content-type"})`
);

const aiConfig = await api("/api/agent/profile");
assert(aiConfig.response.ok, "perfil de IA accesible", JSON.stringify(aiConfig.body));
assert(aiConfig.body?.aiConfigured === true, "token de IA resuelto desde el entorno de prueba");

const profile = await api("/api/agent/profile", {
  method: "PUT",
  body: JSON.stringify({ enabled: true, activeInNewConversations: true, disabledChannels: [] }),
});
assert(profile.response.ok, "perfil habilitado para WhatsApp");

const connection = await api("/api/settings/whatsapp", {
  method: "PUT",
  body: JSON.stringify({ wabaId: "WABA-E2E-IA", phoneNumberId, token: "token-local-mock" }),
});
assert(connection.response.ok, "WhatsApp de prueba conectado");
await api("/api/dev/wa-mock/outbox", { method: "DELETE" });

const inbound = await api("/api/dev/wa-mock/inbound", {
  method: "POST",
  body: JSON.stringify({
    phoneNumberId,
    from: `521555${String(Date.now()).slice(-7)}`,
    name: contactName,
    text: inboundText,
    waMessageId: `wamid.e2e.ai.${suffix}`,
  }),
});
assert(inbound.response.ok, "mensaje entrante aceptado por el webhook local", JSON.stringify(inbound.body));

const conversation = await waitFor(async () => {
  const result = await api("/api/conversations");
  return result.body?.conversations?.find((item) => item.contact?.name === contactName) ?? null;
});
assert(Boolean(conversation), "conversación creada en Bandeja");

const aiReply = await waitFor(async () => {
  const result = await api(`/api/conversations/${conversation.id}/messages`);
  return result.body?.messages?.find((message) =>
    message.direction === "out" && message.aiGenerated === true && message.text?.includes(suffix)
  ) ?? null;
});
assert(Boolean(aiReply), "la cola genera y persiste una respuesta IA", aiReply?.text);
assert(
  aiReply?.status === "pending" || aiReply?.status === "sent",
  "la respuesta IA queda aceptada por el canal",
  aiReply?.status
);

const outboxResult = await api("/api/dev/wa-mock/outbox");
const delivered = outboxResult.body?.outbox?.some((item) =>
  item.body?.text?.body?.includes(suffix)
);
assert(delivered, "el mock de WhatsApp recibió la respuesta generada por la IA");
console.log("E2E IA Bandeja: OK");
