"use client";

import { confirmAction, showProblem } from "@/components/ui/confirm";
import { SYSTEM_PIPELINES } from "@/lib/pipeline";
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import {
  BadgeCheck, Filter, Flag, LayoutGrid, Link2, Mail, MessageSquare, MoveRight, Package, Play,
  RefreshCw, Save, Send, StickyNote, Trash2, Workflow,
} from "lucide-react";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { emptyFlow, type AutomationFlow, type FlowNode } from "@/lib/automation-flows";
import { cn } from "@/lib/utils";

const NODE_WIDTH = 224;
const NODE_HEIGHT = 84;

const PALETTE = [
  { type: "trigger", subtype: "message_keyword", label: "Mensaje con palabras clave", icon: MessageSquare, tone: "bg-success-tint text-success-text" },
  { type: "trigger", subtype: "stage_change", label: "Mover a etapa específica", icon: Flag, tone: "bg-success-tint text-success-text" },
  { type: "condition", subtype: "keyword", label: "Si contiene palabra", icon: Filter, tone: "bg-warning-tint text-warning-text" },
  { type: "action", subtype: "send_product", label: "Enviar ficha", icon: Package, tone: "bg-info-tint text-info-text" },
  { type: "action", subtype: "reply", label: "Responder", icon: Send, tone: "bg-info-tint text-info-text" },
  { type: "action", subtype: "set_status", label: "Registrar estatus", icon: BadgeCheck, tone: "bg-info-tint text-info-text" },
  { type: "action", subtype: "add_note", label: "Agregar nota", icon: StickyNote, tone: "bg-info-tint text-info-text" },
  { type: "action", subtype: "move_stage", label: "Mover etapa", icon: MoveRight, tone: "bg-info-tint text-info-text" },
  { type: "action", subtype: "send_email", label: "Enviar correo", icon: Mail, tone: "bg-info-tint text-info-text" },
] as const;

/** Categorías visibles en la paleta: el disparo inicia el flujo, la condición
 * filtra y las acciones ejecutan. Un flujo sin disparo nunca se guarda. */
const CATEGORIAS = [
  { type: "trigger", titulo: "Disparadores", ayuda: "Inician el flujo. Agrega uno antes de las acciones.", etiqueta: "Disparo" },
  { type: "condition", titulo: "Condiciones", ayuda: "Filtran el mensaje antes de continuar.", etiqueta: "Condición" },
  { type: "action", titulo: "Acciones", ayuda: "Se ejecutan cuando se cumple el disparo.", etiqueta: "Acción" },
] as const;

const DISPARADOR = PALETTE.find((item) => item.type === "trigger");

type Product = { id: string; name: string };
type Stage = { id: string; name: string };
type Conversation = { id: string; contact: { name: string } };
type EmailAccount = { id: string; label: string | null; email: string; enabled: boolean };
type TeamMember = { id: string; name: string; email: string };
type Simulacion = { nodos: string[]; aristas: string[]; indice: number };
type Execution = {
  id: string;
  ruleId: string;
  triggeredBy: string;
  status: string;
  attempts: number;
  scheduledAt: string;
  startedAt: string | null;
  sentAt: string | null;
  error: string | null;
  createdAt: string;
  conversationId: string;
};

const EXECUTION_STATUS: Record<string, { label: string; tone: string }> = {
  sent: { label: "Completado", tone: "text-success-text" },
  failed: { label: "Error", tone: "text-danger-text" },
  running: { label: "Ejecutando", tone: "text-warning-text" },
  queued: { label: "En cola", tone: "text-text-2" },
  cancelled: { label: "Cancelado", tone: "text-text-3" },
};

function executionDate(value: string): string {
  return new Date(value).toLocaleString("es-MX", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function simular(flow: AutomationFlow, mensaje: string): { nodos: string[]; aristas: string[] } {
  const texto = mensaje.toLowerCase();
  const coincide = (keywords: string[] | undefined) =>
    (keywords ?? []).some((keyword) => texto.includes(keyword.toLowerCase()));
  const disparador = flow.nodes.find((node) =>
    node.type === "trigger" && (node.subtype === "stage_change" || coincide(node.config?.keywords))
  );
  if (!disparador) return { nodos: [], aristas: [] };
  const porEtapa = disparador.subtype === "stage_change";
  const nodos = [disparador.id];
  const aristas: string[] = [];
  const vistos = new Set([disparador.id]);
  let actual = disparador.id;
  for (;;) {
    const saliente = flow.edges.find((edge) => edge.from === actual && !vistos.has(edge.to));
    if (!saliente) break;
    const destino = flow.nodes.find((node) => node.id === saliente.to);
    if (!destino) break;
    if (destino.type === "condition" && !porEtapa && !coincide(destino.config?.keywords)) break;
    aristas.push(saliente.id);
    nodos.push(destino.id);
    vistos.add(destino.id);
    actual = destino.id;
  }
  return { nodos, aristas };
}

function acomodar(flow: AutomationFlow): AutomationFlow {
  const ids = new Set(flow.nodes.map((node) => node.id));
  const entrantes = new Set(flow.edges.filter((edge) => ids.has(edge.to)).map((edge) => edge.to));
  const cola = flow.nodes.filter((node) => !entrantes.has(node.id)).map((node) => node.id);
  if (!cola.length && flow.nodes.length) cola.push(flow.nodes[0]!.id);
  const nivel = new Map<string, number>();
  const visitados = new Set<string>();
  while (cola.length) {
    const id = cola.shift()!;
    if (visitados.has(id)) continue;
    visitados.add(id);
    const actual = nivel.get(id) ?? 0;
    for (const edge of flow.edges.filter((item) => item.from === id)) {
      nivel.set(edge.to, Math.max(nivel.get(edge.to) ?? 0, actual + 1));
      cola.push(edge.to);
    }
  }
  for (const node of flow.nodes) if (!nivel.has(node.id)) nivel.set(node.id, 0);
  const porNivel = new Map<number, string[]>();
  for (const node of flow.nodes) {
    const d = nivel.get(node.id) ?? 0;
    porNivel.set(d, [...(porNivel.get(d) ?? []), node.id]);
  }
  const posiciones = new Map<string, { x: number; y: number }>();
  for (const [d, idsNivel] of porNivel) {
    idsNivel.forEach((id, index) => posiciones.set(id, { x: 60 + d * 300, y: 60 + index * 130 }));
  }
  return { ...flow, nodes: flow.nodes.map((node) => ({ ...node, ...(posiciones.get(node.id) ?? {}) })) };
}

export function problemasFlujo(flow: AutomationFlow): string[] {
  const problemas: string[] = [];
  const disparo = flow.nodes.find((node) => node.type === "trigger");
  if (!disparo) {
    problemas.push(`Agrega un bloque de disparo: «${DISPARADOR?.label ?? "Mensaje con palabras clave"}».`);
  } else {
    if (disparo.subtype === "stage_change" && !disparo.config?.stageId) problemas.push("Elige la etapa que dispara el flujo.");
    if (disparo.subtype !== "stage_change" && !disparo.config?.keywords?.length) problemas.push("Escribe las palabras clave del disparo.");
    if (!flow.edges.some((edge) => edge.from === disparo.id)) problemas.push("Conecta el disparo con una acción.");
  }
  const acciones = flow.nodes.filter((node) => node.type === "action" || node.type === "condition");
  if (!acciones.length) problemas.push("Agrega al menos una acción.");
  for (const nodo of acciones) {
    if (nodo.subtype === "send_product" && !nodo.config?.productId) problemas.push(`Elige el producto en «${nodo.label}».`);
    if ((nodo.subtype === "reply" || nodo.subtype === "add_note") && !nodo.config?.text?.trim()) problemas.push(`Escribe el texto en «${nodo.label}».`);
    if (nodo.subtype === "move_stage" && !nodo.config?.stageId) problemas.push(`Elige la etapa en «${nodo.label}».`);
    if (nodo.subtype === "send_email") {
      if (!nodo.config?.emailAccountId) problemas.push(`Elige la cuenta de correo en «${nodo.label}».`);
      if (!nodo.config?.subject?.trim()) problemas.push(`Escribe el asunto en «${nodo.label}».`);
      if (!nodo.config?.body?.trim()) problemas.push(`Escribe el cuerpo en «${nodo.label}».`);
      if (!nodo.config?.teamMemberIds?.length && !nodo.config?.manualEmails?.length && !nodo.config?.includeContactEmail) problemas.push(`Agrega destinatarios en «${nodo.label}».`);
    }
    if (!flow.edges.some((edge) => edge.from === nodo.id || edge.to === nodo.id)) problemas.push(`Conecta «${nodo.label}».`);
  }
  return problemas;
}

const PANELS = [
  { id: "blocks", label: "Bloques" },
  { id: "canvas", label: "Lienzo" },
  { id: "config", label: "Configurar" },
] as const;

export function AutomationFlowsClient() {
  const [flow, setFlow] = useState<AutomationFlow>(emptyFlow);
  const [flows, setFlows] = useState<AutomationFlow[]>([]);
  const [selectedId, setSelectedId] = useState<string>("action-1");
  const [panel, setPanel] = useState<(typeof PANELS)[number]["id"]>("canvas");
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [wire, setWire] = useState<{ from: string; x: number; y: number } | null>(null);
  const [simulacion, setSimulacion] = useState<Simulacion | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [stages, setStages] = useState<Stage[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [testConversationId, setTestConversationId] = useState("");
  const [testMessage, setTestMessage] = useState("Hola, quiero información");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [executionsLoading, setExecutionsLoading] = useState(false);
  const [emailAccounts, setEmailAccounts] = useState<EmailAccount[]>([]);
  const [teamMembers, setTeamMembers] = useState<TeamMember[]>([]);
  const dragRef = useRef<{ id: string; pointerX: number; pointerY: number; x: number; y: number } | null>(null);
  const linkingRef = useRef<string | null>(null);
  const canvasRef = useRef<HTMLDivElement>(null);
  const problemas = useMemo(() => problemasFlujo(flow), [flow]);

  const loadExecutions = useCallback(async () => {
    setExecutionsLoading(true);
    const params = new URLSearchParams({ ruleId: `flow:${flow.id}`, limit: "20" });
    const res = await fetch(`/api/automations/executions?${params.toString()}`).catch(() => null);
    const data = await res?.json().catch(() => null) as { executions?: Execution[] } | null;
    setExecutions(res?.ok ? data?.executions ?? [] : []);
    setExecutionsLoading(false);
  }, [flow.id]);

  const loadFlows = useCallback(async () => {
    const res = await fetch("/api/automation-flows").catch(() => null);
    const data = await res?.json().catch(() => null) as { flows?: AutomationFlow[] } | null;
    if (res?.ok) setFlows(data?.flows ?? []);
  }, []);

  useEffect(() => {
    void loadFlows();
    void fetch("/api/catalog?limit=500").then((r) => r.ok ? r.json() : null).then((d: { products?: Product[] } | null) => {
      const lista = d?.products ?? [];
      setProducts(lista);
      setFlow((current) => {
        const pendiente = current.nodes.find((node) => node.subtype === "send_product" && !node.config?.productId);
        if (!pendiente || !lista.length) return current;
        return {
          ...current,
          nodes: current.nodes.map((node) => node.id === pendiente.id
            ? { ...node, config: { ...node.config, productId: lista[0]!.id } }
            : node),
        };
      });
    }).catch(() => {});
    void fetch("/api/email/accounts").then((r) => r.ok ? r.json() : null).then((d: { accounts?: EmailAccount[] } | null) => setEmailAccounts(d?.accounts ?? [])).catch(() => {});
    void fetch("/api/settings/team").then((r) => r.ok ? r.json() : null).then((d: { members?: TeamMember[] } | null) => setTeamMembers(d?.members ?? [])).catch(() => {});
    void Promise.all(SYSTEM_PIPELINES.map((pipeline) =>
      fetch(`/api/pipeline/stages?pipeline=${pipeline}`).then((r) => r.ok ? r.json() : null).catch(() => null)
    )).then((respuestas) => {
      const todas = respuestas.flatMap((d) => (d as { stages?: Stage[] } | null)?.stages ?? []);
      setStages(todas.filter((item, index) => todas.findIndex((otro) => otro.id === item.id) === index));
    });
    void fetch("/api/conversations").then((r) => r.ok ? r.json() : null).then((d: { conversations?: Conversation[] } | null) => {
      const lista = d?.conversations ?? [];
      setConversations(lista);
      setTestConversationId((actual) => actual || lista[0]?.id || "");
    }).catch(() => {});
  }, [loadFlows]);

  useEffect(() => {
    void loadExecutions();
  }, [loadExecutions]);

  useEffect(() => {
    if (!simulacion || simulacion.indice >= simulacion.nodos.length - 1) return;
    const temporizador = setTimeout(() => {
      setSimulacion((actual) => actual ? { ...actual, indice: actual.indice + 1 } : actual);
    }, 650);
    return () => clearTimeout(temporizador);
  }, [simulacion]);

  // En pantallas angostas no caben las tres columnas: se muestra una a la vez.
  function addNode(item: (typeof PALETTE)[number]) {
    const id = `${item.subtype}_${Date.now().toString(36)}`;
    const node: FlowNode = {
      id,
      type: item.type,
      subtype: item.subtype,
      label: item.label,
      x: 60 + flow.nodes.length * 300,
      y: 60,
      config: item.subtype === "message_keyword" || item.subtype === "keyword" ? { keywords: ["información"] } : {},
    };
    setFlow((current) => acomodar({ ...current, nodes: [...current.nodes, node] }));
    setSelectedId(id);
    setPanel("config");
  }

  function updateNode(patch: Partial<FlowNode>) {
    setFlow((current) => ({
      ...current,
      nodes: current.nodes.map((node) => node.id === selectedId ? { ...node, ...patch } : node),
    }));
  }

  function updateConfig(patch: Record<string, unknown>) {
    const node = flow.nodes.find((item) => item.id === selectedId);
    if (!node) return;
    updateNode({ config: { ...node.config, ...patch } });
  }

  function removeNode(id: string) {
    setFlow((current) => ({
      ...current,
      nodes: current.nodes.filter((node) => node.id !== id),
      edges: current.edges.filter((edge) => edge.from !== id && edge.to !== id),
    }));
    if (selectedId === id) setSelectedId("");
  }

  function canvasPoint(clientX: number, clientY: number) {
    const el = canvasRef.current;
    const rect = el?.getBoundingClientRect();
    if (!el || !rect) return { x: clientX, y: clientY };
    return { x: clientX - rect.left + el.scrollLeft, y: clientY - rect.top + el.scrollTop };
  }

  function connect(from: string, to: string, sourceHandle?: "yes" | "no") {
    if (from === to) return;
    setFlow((current) => ({
      ...current,
      edges: current.edges.some((edge) => edge.from === from && edge.to === to && (edge.sourceHandle ?? "yes") === (sourceHandle ?? "yes"))
        ? current.edges
        : [...current.edges, { id: `edge_${Date.now().toString(36)}`, from, to, sourceHandle }],
    }));
  }

  function startLink(event: ReactPointerEvent, nodeId: string, sourceHandle?: "yes" | "no") {
    event.stopPropagation();
    linkingRef.current = `${nodeId}:${sourceHandle ?? "default"}`;
    setWire({ from: nodeId, ...canvasPoint(event.clientX, event.clientY) });
  }

  useEffect(() => {
    const move = (event: PointerEvent) => {
      if (!linkingRef.current) return;
      setWire((current) => current ? { ...current, ...canvasPoint(event.clientX, event.clientY) } : current);
    };
    const up = (event: PointerEvent) => {
      const link = linkingRef.current;
      if (!link) return;
      const [from, handle] = link.split(":");
      const target = (document.elementFromPoint(event.clientX, event.clientY) as HTMLElement | null)
        ?.closest<HTMLElement>("[data-input-node]")?.dataset.inputNode;
      if (target && from) connect(from, target, handle === "yes" || handle === "no" ? handle : undefined);
      linkingRef.current = null;
      setWire(null);
    };
    const key = (event: KeyboardEvent) => {
      if (!selectedEdgeId) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      if (event.key !== "Delete" && event.key !== "Backspace") return;
      setFlow((current) => ({ ...current, edges: current.edges.filter((edge) => edge.id !== selectedEdgeId) }));
      setSelectedEdgeId(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", key);
    };
  }, [selectedEdgeId]);

  async function save(): Promise<boolean> {
    const pendientes = problemasFlujo(flow);
    if (pendientes.length) {
      setError(`Completa el flujo antes de guardar: ${pendientes.join(" ")}`);
      return false;
    }
    setSaving(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/automation-flows", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(flow),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as { flow?: AutomationFlow; error?: { message?: string } } | null;
    setSaving(false);
    if (!res?.ok) { setError(data?.error?.message ?? "No se pudo guardar el flujo."); return false; }
    if (data?.flow) setFlow(acomodar(data.flow));
    setMessage("Flujo guardado.");
    await loadFlows();
    await loadExecutions();
    return true;
  }

  function newFlow() {
    setFlow(acomodar(emptyFlow()));
    setSelectedId("action-1");
    setSelectedEdgeId(null);
    setSimulacion(null);
    setMessage(null);
    setError(null);
    canvasRef.current?.scrollTo({ left: 0, top: 0, behavior: "smooth" });
  }

  async function test() {
    const porEtapa = flow.nodes.some((node) => node.type === "trigger" && node.subtype === "stage_change");
    if (porEtapa) {
      if (!await save()) return;
      const recorrido = simular(flow, testMessage);
      setSimulacion(recorrido.nodos.length ? { ...recorrido, indice: 0 } : null);
      setMessage("Flujo guardado. Mueve un lead a la etapa elegida en el pipeline para activarlo.");
      void loadExecutions();
      return;
    }
    if (!testConversationId || !testMessage.trim()) {
      setError("Elige un chat de prueba y escribe el mensaje.");
      return;
    }
    setError(null);
    setMessage(null);
    setSimulacion(null);
    if (!await save()) return;
    const contact = conversations.find((item) => item.id === testConversationId);
    const res = await fetch("/api/automation-flows/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        conversationId: testConversationId,
        contactId: contact?.id ?? "",
        message: testMessage,
      }),
    }).catch(() => null);
    const data = await res?.json().catch(() => null) as { executed?: number; steps?: string[]; error?: { message?: string } } | null;
    if (!res?.ok) { setError(data?.error?.message ?? "No se pudo ejecutar la prueba."); return; }
    const recorrido = simular(flow, testMessage);
    setSimulacion(recorrido.nodos.length ? { ...recorrido, indice: 0 } : null);
    setMessage(data?.executed ? `Flujos ejecutados: ${data.executed}. ${data.steps?.join(" · ") ?? ""}` : "Ningún flujo coincide con ese mensaje.");
    void loadExecutions();
  }

  function onPointerDown(event: ReactPointerEvent, node: FlowNode) {
    dragRef.current = { id: node.id, pointerX: event.clientX, pointerY: event.clientY, x: node.x, y: node.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent) {
    const drag = dragRef.current;
    if (!drag) return;
    setFlow((current) => ({
      ...current,
      nodes: current.nodes.map((node) => node.id === drag.id
        ? { ...node, x: Math.max(0, drag.x + event.clientX - drag.pointerX), y: Math.max(0, drag.y + event.clientY - drag.pointerY) }
        : node),
    }));
  }

  async function removeFlow(item: AutomationFlow) {
    if (!(await confirmAction({ title: `¿Eliminar el flujo «${item.name}»?`, description: "Dejará de ejecutarse. Esta acción no se puede deshacer.", confirmLabel: "Eliminar flujo", tone: "danger" }))) return;
    const response = await fetch(`/api/automation-flows?id=${item.id}`, { method: "DELETE" }).catch(() => null);
    if (!response?.ok) await showProblem("No se pudo eliminar el flujo", "Sigue guardado. Revisa tu conexión e intenta de nuevo.");
    await loadFlows();
  }

  const selected = flow.nodes.find((node) => node.id === selectedId) ?? null;
  const stageTrigger = flow.nodes.some((node) => node.type === "trigger" && node.subtype === "stage_change");

  return (
    <div className="flex h-full min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <Input value={flow.name} onChange={(event) => setFlow((current) => ({ ...current, name: event.target.value }))} className="max-w-xs" aria-label="Nombre del flujo" />
        <AddButton variant="outline" onClick={newFlow}>Crear flujo</AddButton>
        <Button size="sm" variant="outline" title="Acomodar los bloques en orden de ejecución" onClick={() => { setFlow((current) => acomodar(current)); canvasRef.current?.scrollTo({ left: 0, top: 0, behavior: "smooth" }); }}><LayoutGrid className="mr-1 h-4 w-4" /> Acomodar</Button>
        <Button size="sm" variant="outline" aria-pressed={flow.enabled} title={flow.enabled ? "Pausar el flujo (se aplica al guardar)" : "Activar el flujo (se aplica al guardar)"} onClick={() => setFlow((current) => ({ ...current, enabled: !current.enabled }))}>
          <span aria-hidden className={cn("h-2 w-2 rounded-full", flow.enabled ? "bg-success" : "bg-text-3")} />{flow.enabled ? "Activo" : "Pausado"}
        </Button>
        <Button size="sm" disabled={saving} onClick={() => void save()}><Save className="mr-1 h-4 w-4" /> Guardar</Button>
        <div className="flex w-full flex-wrap items-center gap-2 lg:ml-auto lg:w-auto">
          <select aria-label="Chat de prueba" value={testConversationId} onChange={(event) => setTestConversationId(event.target.value)} className="h-9 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm lg:flex-none">
            <option value="">Chat de prueba…</option>
            {conversations.map((item) => <option key={item.id} value={item.id}>{item.contact.name}</option>)}
          </select>
          <Input value={testMessage} onChange={(event) => setTestMessage(event.target.value)} className="min-w-0 flex-1 lg:w-56 lg:flex-none" aria-label="Mensaje de prueba" />
          <Button size="sm" variant="secondary" disabled={(!stageTrigger && !testConversationId) || !testMessage.trim()} onClick={() => void test()}><Play className="mr-1 h-4 w-4" /> Probar</Button>
        </div>
      </header>

      {message && <p role="status" className="mx-4 mt-2 rounded-md border border-success-soft bg-success-tint px-3 py-2 text-xs text-success-text">{message}</p>}
      {error && <p role="alert" className="mx-4 mt-2 rounded-md border border-danger-soft bg-danger-tint px-3 py-2 text-xs text-danger-text">{error}</p>}

      <div role="group" aria-label="Vista del editor" className="flex gap-1 border-b p-2 lg:hidden">
        {PANELS.map((item) => (
          <Button key={item.id} size="sm" className="flex-1" variant={panel === item.id ? "default" : "outline"} aria-pressed={panel === item.id} onClick={() => setPanel(item.id)}>
            {item.label}
          </Button>
        ))}
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)_280px]">
        <aside className={cn("space-y-3 overflow-y-auto border-r p-3 lg:block", panel !== "blocks" && "hidden")}>
          <p className="text-xs font-semibold uppercase text-text-3">Bloques</p>
          {CATEGORIAS.map((categoria) => (
            <div key={categoria.type} className="space-y-2">
              <p className="text-[11px] font-semibold uppercase text-text-2">{categoria.titulo}</p>
              <p className="text-[10px] leading-snug text-text-3">{categoria.ayuda}</p>
              {PALETTE.filter((item) => item.type === categoria.type).map((item) => {
                const Icon = item.icon;
                return (
                  <button key={item.subtype} type="button" onClick={() => addNode(item)} className="flex w-full items-center gap-2 rounded-lg border bg-card p-2 text-left text-xs hover:border-brand">
                    <span className={cn("rounded p-1.5", item.tone)}><Icon className="h-3.5 w-3.5" /></span>
                    <span className="min-w-0 flex-1 leading-snug">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
           <p className="pt-3 text-xs font-semibold uppercase text-text-3">Flujos guardados</p>
           {flows.length === 0 ? <p className="text-xs text-text-3">Sin flujos guardados.</p> : flows.map((item) => (
             <div key={item.id} className="rounded-lg border bg-card p-2 text-xs">
               <button type="button" className="w-full truncate text-left font-medium" onClick={() => { setFlow(acomodar(item)); setSelectedId(item.nodes[0]?.id ?? ""); setPanel("canvas"); canvasRef.current?.scrollTo({ left: 0, top: 0, behavior: "smooth" }); }}>{item.name}</button>
               <div className="mt-1 flex items-center justify-between gap-2 text-[10px] text-text-3">
                 <span>{item.updatedAt ? `Actualizado ${executionDate(item.updatedAt)}` : "Sin fecha de actualización"}</span>
                 <span className={item.enabled ? "text-success-text" : "text-text-3"}>{item.enabled ? "Activo" : "Pausado"}</span>
               </div>
               <button type="button" className="mt-1 min-h-7 text-danger-text hover:underline" onClick={() => void removeFlow(item)}>Eliminar</button>
             </div>
          ))}
        </aside>

        <div className={cn("min-h-0 flex-col overflow-hidden lg:flex", panel === "canvas" ? "flex" : "hidden")}>
          <div className="shrink-0 border-b bg-card px-3 py-2 text-xs text-text-3">
            {wire
              ? "Suelta sobre la entrada del nodo destino"
              : problemas.length
                ? `Pendiente: ${problemas[0]} · Arrastra la salida de un nodo hasta la entrada de otro`
                : "Listo para guardar y probar · Arrastra la salida de un nodo hasta la entrada de otro · clic en una línea y Supr para borrarla"}
          </div>
          <div ref={canvasRef} className="relative flex-1 overflow-auto bg-surface-bright" onPointerMove={onPointerMove} onPointerUp={() => { dragRef.current = null; }}>
          <div className="relative min-h-[720px] min-w-[1200px]" style={{ backgroundImage: "radial-gradient(circle, var(--border) 1px, transparent 1px)", backgroundSize: "22px 22px" }}>
            <svg className="absolute inset-0 h-full w-full">
              <defs>
                <marker id="flow-arrow" markerWidth="10" markerHeight="10" refX="9" refY="3" orient="auto" markerUnits="strokeWidth" style={{ color: "var(--accent)" }}>
                  <path d="M 0 0 L 0 6 L 9 3 z" fill="currentColor" />
                </marker>
              </defs>
              {flow.edges.map((edge) => {
                const from = flow.nodes.find((node) => node.id === edge.from);
                const to = flow.nodes.find((node) => node.id === edge.to);
                if (!from || !to) return null;
                const x1 = from.x + NODE_WIDTH;
                const y1 = from.y + NODE_HEIGHT / 2;
                const x2 = to.x;
                const y2 = to.y + NODE_HEIGHT / 2;
                const pasoArista = simulacion?.aristas.indexOf(edge.id) ?? -1;
                const recorrida = simulacion !== null && pasoArista >= 0 && pasoArista < simulacion.indice;
                return (
                  <path
                    key={edge.id}
                    d={`M ${x1} ${y1} C ${x1 + 60} ${y1}, ${x2 - 60} ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke={recorrida ? "var(--success)" : selectedEdgeId === edge.id ? "var(--destructive)" : "var(--accent)"}
                    strokeWidth={recorrida || selectedEdgeId === edge.id ? 4 : 2}
                    markerEnd="url(#flow-arrow)"
                    className="cursor-pointer"
                    onClick={(event) => { event.stopPropagation(); setSelectedEdgeId(edge.id); }}
                  />
                );
              })}
              {wire && (() => {
                const from = flow.nodes.find((node) => node.id === wire.from);
                if (!from) return null;
                const x1 = from.x + NODE_WIDTH;
                const y1 = from.y + NODE_HEIGHT / 2;
                return <path d={`M ${x1} ${y1} C ${x1 + 60} ${y1}, ${wire.x - 60} ${wire.y}, ${wire.x} ${wire.y}`} fill="none" stroke="var(--accent)" strokeWidth="2" strokeDasharray="6 4" markerEnd="url(#flow-arrow)" />;
              })()}
            </svg>
            {flow.nodes.map((node) => {
              const item = PALETTE.find((option) => option.subtype === node.subtype);
              const Icon = item?.icon ?? Workflow;
              const paso = simulacion?.nodos.indexOf(node.id) ?? -1;
              const ejecutando = simulacion !== null && paso === simulacion.indice;
              const completado = simulacion !== null && paso >= 0 && paso < simulacion.indice;
              return (
                <div
                  key={node.id}
                  onPointerDown={(event) => onPointerDown(event, node)}
                  onClick={() => setSelectedId(node.id)}
                  className={cn(
                    "absolute cursor-move rounded-xl border bg-card p-3 shadow-sm",
                    ejecutando ? "border-success ring-2 ring-success-soft" : completado ? "border-success bg-success-tint" : selectedId === node.id ? "border-brand ring-2 ring-brand-soft" : "border-border"
                  )}
                  style={{ left: node.x, top: node.y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                >
                  <div className="flex items-center gap-2">
                    <span className={cn("rounded p-1.5", item?.tone ?? "bg-secondary")}><Icon className="h-3.5 w-3.5" /></span>
                    <span title={node.label} className="truncate text-xs font-semibold">{node.label}</span>
                    {ejecutando && <span className="ml-auto shrink-0 text-[9px] font-semibold text-success-text">Ejecutando…</span>}
                    {completado && <span className="ml-auto shrink-0 text-[9px] font-semibold text-success-text">Listo</span>}
                  </div>
                  <p className="mt-2 truncate text-[10px] text-text-3">{node.type === "trigger" ? "Disparo · Cuando suceda" : node.type === "condition" ? "Condición · Si se cumple" : "Acción · Entonces"}</p>
                   {node.type === "condition" ? (
                     <>
                       <button type="button" aria-label="Salida SÍ" title="Rama SÍ" onPointerDown={(event) => startLink(event, node.id, "yes")} className="absolute -right-2 top-[35%] h-4 w-4 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-success bg-background hover:scale-125" />
                       <span className="absolute -right-10 top-[35%] -translate-y-1/2 text-[9px] font-semibold text-success-text">SÍ</span>
                       <button type="button" aria-label="Salida NO" title="Rama NO" onPointerDown={(event) => startLink(event, node.id, "no")} className="absolute -right-2 top-[70%] h-4 w-4 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-danger bg-background hover:scale-125" />
                       <span className="absolute -right-10 top-[70%] -translate-y-1/2 text-[9px] font-semibold text-danger-text">NO</span>
                     </>
                   ) : <button type="button" aria-label="Salida" title="Arrastra hasta la entrada de otro nodo" onPointerDown={(event) => startLink(event, node.id)} className="absolute -right-2 top-1/2 h-4 w-4 -translate-y-1/2 cursor-crosshair rounded-full border-2 border-brand bg-background hover:scale-125" />}
                  <span
                    data-input-node={node.id}
                    aria-label="Entrada"
                    title="Suelta aquí la conexión"
                    className={cn(
                      "absolute -left-2 top-1/2 h-5 w-5 -translate-y-1/2 rounded-full border-2 bg-background",
                      wire && wire.from !== node.id ? "border-brand ring-4 ring-brand-soft" : "border-text-3"
                    )}
                  />
                </div>
              );
            })}
          </div>
          </div>
        </div>

        <aside className={cn("overflow-y-auto border-l p-3 lg:block", panel !== "config" && "hidden")}>
          <Card>
            <CardHeader className="pb-2"><CardTitle className="text-sm">Configurar nodo</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              {!selected ? <p className="text-xs text-text-3">Selecciona un nodo.</p> : (
                <>
                  <label className="space-y-1 text-xs text-text-2">Etiqueta
                    <Input value={selected.label} onChange={(event) => updateNode({ label: event.target.value })} />
                  </label>
                  {selected.type === "trigger" && (
                    <p className="rounded-md border border-success-soft bg-success-tint p-2 text-[11px] text-success-text">
                      {selected.subtype === "stage_change"
                        ? "Este disparo se activa cuando un lead entra a la etapa que elijas abajo. Guarda el ID de la etapa, así sigue funcionando aunque la renombres."
                        : "Este es el bloque de disparo: cuando un mensaje contenga las palabras clave, el flujo comienza aquí. Sin él no se puede guardar."}
                    </p>
                  )}
                  {(selected.subtype === "message_keyword" || selected.subtype === "keyword") && (
                    <label className="space-y-1 text-xs text-text-2">Palabras clave (separadas por coma)
                      <Input
                        value={(selected.config?.keywords ?? []).join(", ")}
                        onChange={(event) => updateConfig({ keywords: event.target.value.split(",").map((word) => word.trim()).filter(Boolean) })}
                      />
                    </label>
                  )}
                  {selected.subtype === "send_product" && (
                    <label className="space-y-1 text-xs text-text-2">Producto
                      <select value={selected.config?.productId ?? ""} onChange={(event) => updateConfig({ productId: event.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">Elige un producto…</option>
                        {products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
                      </select>
                    </label>
                  )}
                  {(selected.subtype === "reply" || selected.subtype === "add_note") && (
                    <label className="space-y-1 text-xs text-text-2">Texto
                      <Textarea rows={3} value={selected.config?.text ?? ""} onChange={(event) => updateConfig({ text: event.target.value })} />
                    </label>
                  )}
                  {selected.subtype === "set_status" && (
                    <label className="space-y-1 text-xs text-text-2">Estatus
                      <select value={selected.config?.status ?? "activo"} onChange={(event) => updateConfig({ status: event.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                        <option value="activo">Activo</option><option value="pausado">Pausado</option><option value="cerrado">Cerrado</option><option value="perdido">Perdido</option>
                      </select>
                    </label>
                  )}
                  {selected.subtype === "stage_change" && (
                    <label className="space-y-1 text-xs text-text-2">Etapa que dispara el flujo
                      <select value={selected.config?.stageId ?? ""} onChange={(event) => updateConfig({ stageId: event.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">Elige una etapa…</option>
                        {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
                      </select>
                    </label>
                  )}
                  {selected.subtype === "move_stage" && (
                    <label className="space-y-1 text-xs text-text-2">Etapa destino
                      <select value={selected.config?.stageId ?? ""} onChange={(event) => updateConfig({ stageId: event.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                        <option value="">Elige una etapa…</option>
                        {stages.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
                      </select>
                    </label>
                  )}
                  {selected.subtype === "send_email" && (
                    <div className="space-y-3">
                      <label className="space-y-1 text-xs text-text-2">Cuenta de correo
                        <select value={selected.config?.emailAccountId ?? ""} onChange={(event) => updateConfig({ emailAccountId: event.target.value })} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
                          <option value="">Elige una cuenta…</option>
                          {emailAccounts.filter((account) => account.enabled).map((account) => <option key={account.id} value={account.id}>{account.label || account.email}</option>)}
                        </select>
                      </label>
                      <div className="space-y-1 text-xs text-text-2">
                        <p>Miembros del equipo</p>
                        {teamMembers.length ? teamMembers.map((member) => {
                          const checked = selected.config?.teamMemberIds?.includes(member.id) ?? false;
                          return <label key={member.id} className="flex items-center gap-2"><input type="checkbox" checked={checked} onChange={(event) => updateConfig({ teamMemberIds: event.target.checked ? [...(selected.config?.teamMemberIds ?? []), member.id] : (selected.config?.teamMemberIds ?? []).filter((id) => id !== member.id) })} /> {member.name} <span className="text-text-3">{member.email}</span></label>;
                        }) : <p className="text-[11px] text-text-3">Puedes usar correos manuales o el correo del contacto.</p>}
                      </div>
                      <label className="flex items-center gap-2 text-xs text-text-2"><input type="checkbox" checked={selected.config?.includeContactEmail ?? false} onChange={(event) => updateConfig({ includeContactEmail: event.target.checked })} /> Incluir correo del contacto</label>
                      <label className="space-y-1 text-xs text-text-2">Correos manuales, separados por coma
                        <Input value={(selected.config?.manualEmails ?? []).join(", ")} onChange={(event) => updateConfig({ manualEmails: event.target.value.split(",").map((email) => email.trim()).filter(Boolean) })} placeholder="ventas@ejemplo.com, gerente@ejemplo.com" />
                      </label>
                      <label className="space-y-1 text-xs text-text-2">Asunto<Input value={selected.config?.subject ?? ""} onChange={(event) => updateConfig({ subject: event.target.value })} /></label>
                      <label className="space-y-1 text-xs text-text-2">Cuerpo<Textarea rows={4} value={selected.config?.body ?? ""} onChange={(event) => updateConfig({ body: event.target.value })} /></label>
                    </div>
                  )}
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-text-2">Conexiones</p>
                    {flow.edges.filter((edge) => edge.from === selected.id || edge.to === selected.id).map((edge) => (
                      <div key={edge.id} className="flex items-center justify-between rounded-md border p-2 text-[11px]">
                        <span className="flex items-center gap-1"><Link2 className="h-3 w-3" /> {flow.nodes.find((n) => n.id === edge.from)?.label} → {flow.nodes.find((n) => n.id === edge.to)?.label}</span>
                        <button type="button" onClick={() => setFlow((current) => ({ ...current, edges: current.edges.filter((item) => item.id !== edge.id) }))} aria-label="Quitar esta conexión" title="Quitar esta conexión" className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-danger-text hover:bg-danger-tint"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    ))}
                  </div>
                  <Button variant="destructive" size="sm" onClick={() => removeNode(selected.id)}><Trash2 className="mr-1 h-4 w-4" /> Eliminar nodo</Button>
                </>
              )}
           </CardContent>
           </Card>
           <Card className="mt-3">
             <CardHeader className="flex-row items-center justify-between gap-2 pb-2">
               <div>
                 <CardTitle className="text-sm">Historial de ejecuciones</CardTitle>
                 <p className="mt-1 text-[11px] text-text-3">Últimos disparos de este flujo</p>
               </div>
               <Button
                 type="button"
                 size="icon"
                 variant="ghost"
                 aria-label="Actualizar historial de ejecuciones"
                 title="Actualizar historial"
                 disabled={executionsLoading}
                 onClick={() => void loadExecutions()}
               >
                 <RefreshCw className={cn("h-4 w-4", executionsLoading && "animate-spin")} />
               </Button>
             </CardHeader>
             <CardContent className="space-y-2">
               {executionsLoading && !executions.length ? (
                 <p className="text-xs text-text-3">Cargando ejecuciones…</p>
               ) : executions.length === 0 ? (
                 <p className="rounded-md border border-dashed p-3 text-xs text-text-3">
                   Sin ejecuciones todavía. Cuando el flujo se dispare, aquí podrás revisar su resultado y cualquier error.
                 </p>
               ) : executions.map((execution) => {
                 const status = EXECUTION_STATUS[execution.status] ?? { label: execution.status, tone: "text-text-2" };
                 return (
                   <div key={execution.id} className="space-y-1 rounded-md border p-2 text-[11px]">
                     <div className="flex items-center justify-between gap-2">
                       <span className={cn("font-semibold", status.tone)}>{status.label}</span>
                       <time className="text-text-3" dateTime={execution.createdAt}>{executionDate(execution.createdAt)}</time>
                     </div>
                     <p className="text-text-3">Disparado por: {execution.triggeredBy} · Intentos: {execution.attempts}</p>
                     {execution.error && <p className="rounded bg-danger-tint px-2 py-1 text-danger-text">{execution.error}</p>}
                   </div>
                 );
               })}
             </CardContent>
           </Card>
           {simulacion && (
            <Card className="mt-3">
              <CardHeader className="pb-2"><CardTitle className="text-sm">Recorrido de la prueba</CardTitle></CardHeader>
              <CardContent className="space-y-1">
                {simulacion.nodos.map((id, index) => {
                  const nodo = flow.nodes.find((item) => item.id === id);
                  const estado = index < simulacion.indice ? "Listo" : index === simulacion.indice ? "Ejecutando…" : "Pendiente";
                  return (
                    <div key={id} className="flex items-center justify-between rounded-md border px-2 py-1.5 text-[11px]">
                      <span className="truncate">{nodo?.label ?? id}</span>
                      <span className={cn("shrink-0 font-medium", estado === "Pendiente" ? "text-text-3" : "text-success-text")}>{estado}</span>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </aside>
      </div>
    </div>
  );
}
