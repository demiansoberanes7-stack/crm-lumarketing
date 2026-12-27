import { requireSession, UnauthorizedError, type SessionContext } from "@/lib/auth/session";
import { canManageTeam } from "@/lib/auth/team-roles";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { isSuspended } from "@/server/saas/access";
import { subscribe, type SseEvent } from "@/server/events/bus";
import { getConversation } from "@/server/inbox/queries";

/**
 * Canal SSE de la bandeja (contrato sse.md).
 * Headers exactos + heartbeat ~25s para sobrevivir detrás de Caddy/Traefik.
 * El servidor no garantiza replay: el cliente hace catch-up con `since=`.
 */
export const dynamic = "force-dynamic";

const HEARTBEAT_MS = 25_000;
/**
 * Tope por persona, no por negocio. Cada pestaña abre hasta dos suscripciones:
 * con diez para todo el equipo, el quinto asesor con la Bandeja abierta dejaba
 * de recibir mensajes en vivo sin ningún aviso.
 */
const MAX_SSE_CONNECTIONS = 20;
/** Cuánto se recuerda si una conversación es de este asesor. */
const ACCESS_TTL_MS = 15_000;
const encoder = new TextEncoder();

/** Conexiones abiertas por persona y negocio. */
const activeConnections = new Map<string, number>();

/** La conversación a la que se refiere el evento, o null si no es de ninguna. */
function conversationOf(event: SseEvent): string | null {
  if (event.type === "message.new" || event.type === "message.status") return event.data.conversationId;
  if (event.type === "conversation.updated") return (event.data.conversation as { id?: string } | null)?.id ?? null;
  return null;
}

/**
 * Los eventos llevan el texto del mensaje: un asesor solo recibe los de sus
 * clientes, igual que en la Bandeja.
 */
function eventFilter(session: SessionContext): (event: SseEvent) => Promise<boolean> {
  // Los avisos son personales: ni el propietario recibe los de otra persona.
  const personal = (event: SseEvent) => event.type !== "notification.new" || event.data.userId === session.userId;
  if (canManageTeam(session.role)) return async (event) => personal(event);
  const known = new Map<string, { mine: boolean; at: number }>();
  return async (event) => {
    if (!personal(event)) return false;
    const id = conversationOf(event);
    if (!id) return event.type !== "conversation.updated";
    const cached = known.get(id);
    if (cached && Date.now() - cached.at < ACCESS_TTL_MS) return cached.mine;
    const mine = (await getConversation(session.organizationId, id, { userId: session.userId, admin: false })) !== null;
    if (known.size > 500) known.clear();
    known.set(id, { mine, at: Date.now() });
    return mine;
  };
}

export async function GET(req: Request) {
  let session;
  try {
    session = await requireSession();
  } catch (err) {
    if (err instanceof UnauthorizedError) {
      return new Response("No autenticado", { status: 401 });
    }
    throw err;
  }
  const { organizationId } = session;
  const owner = `${organizationId}:${session.userId}`;
  const allows = eventFilter(session);

  const current = activeConnections.get(owner) ?? 0;
  if (current >= MAX_SSE_CONNECTIONS) {
    return Response.json(
      { error: { code: "too_many_connections", message: `Máximo ${MAX_SSE_CONNECTIONS} conexiones en vivo por persona` } },
      { status: 429 }
    );
  }
  activeConnections.set(owner, current + 1);

  let cleanup: (() => void) | null = null;
  // abort + catch de send pueden disparar el cleanup dos veces: sin la
  // bandera el contador se descontaba dos veces.
  let cleaned = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup?.();
        }
      };

      send(`: conectado\n\n`);

      // En fila: comprobar el permiso tarda y los eventos deben salir en orden.
      let queue = Promise.resolve();
      const unsubscribe = subscribe(organizationId, (event) => {
        if (event.type === "member.access" && event.data.userId !== session.userId) return;
        queue = queue.then(async () => {
          if (cleaned || !(await allows(event).catch(() => false))) return;
          send(
            `event: ${event.type}\n` +
              `id: ${Date.now()}\n` +
              `data: ${JSON.stringify(event.data)}\n\n`
          );
          // El permiso de esta conexión se leyó al abrirla y ya no vale. Con el
          // rol nuevo el navegador vuelve a conectar; sin acceso, recibe un 401.
          if (event.type === "member.access") cleanup?.();
        });
      });

      const heartbeat = setInterval(() => {
        send(`: ping\n\n`);
        // Suspendido con la pantalla abierta: deja de recibir mensajes en vivo.
        void isSuspended(organizationId).then(async (yes) => { if (yes && !(await isInstanceOwner(session.userId))) cleanup?.(); }).catch(() => undefined);
      }, HEARTBEAT_MS);

      cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(heartbeat);
        unsubscribe();
        const c = activeConnections.get(owner) ?? 1;
        if (c <= 1) activeConnections.delete(owner);
        else activeConnections.set(owner, c - 1);
        try {
          controller.close();
        } catch {
          // ya cerrado
        }
      };

      req.signal.addEventListener("abort", () => cleanup?.());
    },
    cancel() {
      cleanup?.();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
      Connection: "keep-alive",
    },
  });
}
