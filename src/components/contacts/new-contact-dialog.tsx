"use client";

import { useCallback, useEffect, useState } from "react";
import type { SourceValue, StageDto } from "@/lib/types";
import { contactCreationBlockers, normalizeContactPhone, type ContactStageStatus } from "@/lib/contact-creation-validation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { MemberPicker } from "@/components/member-picker";
import { MediumPicker } from "./medium-picker";
import { canManageTeam } from "@/lib/auth/team-roles";

const SOURCES: { value: SourceValue; label: string }[] = [
  { value: "referido", label: "Referido" },
  { value: "organico", label: "Contenido orgánico" },
  { value: "conocido", label: "Conocido" },
  { value: "anuncio", label: "Anuncio" },
  { value: "compra", label: "Compra" },
  { value: "otro", label: "Otro" },
];

/**
 * Alta manual de un cliente. También abre una oportunidad en el Pipeline para
 * que el negocio pueda registrar futuras ventas.
 * El teléfono es obligatorio porque ES la identidad en WhatsApp: sin él, el
 * contacto no podría recibir ni mandar nada, y sería una ficha muerta.
 */
export function NewContactDialog({
  role,
  onClose,
  onCreated,
  onOpenExisting,
}: {
  role: string;
  onClose: () => void;
  onCreated: () => void;
  /** Duplicado: en vez de un error seco, se ofrece ir a quien ya existe. */
  onOpenExisting: (contactId: string) => void;
}) {
  const isAdmin = canManageTeam(role);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [tipo, setTipo] = useState<"cliente" | "prospecto">("cliente");
  const [source, setSource] = useState<SourceValue>("referido");
  const [referredByContactId, setReferredByContactId] = useState("");
  const [referrers, setReferrers] = useState<Array<{ id: string; name: string }>>([]);
  const [medium, setMedium] = useState("");
  const [mediumDetail, setMediumDetail] = useState("");
  const [notes, setNotes] = useState("");
  const [assignedUserId, setAssignedUserId] = useState<string | null>(null);
  const [stages, setStages] = useState<StageDto[]>([]);
  const [stageStatus, setStageStatus] = useState<ContactStageStatus>("loading");
  const [stageId, setStageId] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [duplicado, setDuplicado] = useState<{ id: string; name: string } | null>(
    null
  );
  const [activeTab, setActiveTab] = useState<"basicos" | "seguimiento">("basicos");

  const loadStages = useCallback(async () => {
    const pipeline = tipo === "cliente" ? "clientes" : "prospectos";
    setStages([]);
    setStageId("");
    setStageStatus("loading");
    const res = await fetch(`/api/pipeline/stages?pipeline=${pipeline}`).catch(() => null);
    const data = res?.ok
      ? ((await res.json().catch(() => null)) as { stages?: StageDto[] } | null)
      : null;
    if (!data || !Array.isArray(data.stages)) {
      // El 500 se leía como «tu embudo no tiene etapas abiertas» y el alta
      // quedaba bloqueada por un pipeline que sí estaba intacto.
      setStageStatus("failed");
      return;
    }
    const abiertas = data.stages.filter((s) => s.kind === "open");
    setStages(abiertas);
    setStageId(abiertas[0]?.id ?? "");
    setStageStatus(abiertas.length > 0 ? "ready" : "empty");
  }, [tipo]);

  useEffect(() => {
    void loadStages();
  }, [loadStages]);

  useEffect(() => {
    let active = true;
    fetch("/api/contacts?limit=200")
      .then((response) => response.ok ? response.json() as Promise<{ contacts?: Array<{ id: string; name: string }> }> : null)
      .then((data) => {
        if (active && Array.isArray(data?.contacts)) setReferrers(data.contacts.filter((contact) => contact.name));
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  async function guardar(borrador = false) {
    setSaving(true);
    setError(null);
    setDuplicado(null);
    const res = await fetch("/api/contacts", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        name: name.trim() || undefined,
        phone: normalizeContactPhone(phone),
        source,
        referredByContactId: source === "referido" ? referredByContactId || undefined : undefined,
        medium: medium || undefined,
        mediumDetail: mediumDetail || undefined,
        notes: notes.trim() || undefined,
        stageId: borrador ? undefined : stageId || undefined,
        isCustomer: tipo === "cliente",
        assignedUserId,
        draft: borrador,
      }),
    }).catch(() => null);
    setSaving(false);

    if (!res) {
      setError("No se pudo guardar. Revisa tu conexión.");
      return;
    }
    const data = (await res.json().catch(() => null)) as {
      error?: { message?: string };
      contact?: { id: string; name: string };
    } | null;

    if (res.status === 409 && data?.contact) {
      setDuplicado({ id: data.contact.id, name: data.contact.name });
      return;
    }
    if (!res.ok) {
      setError(data?.error?.message ?? "No se pudo guardar el cliente");
      return;
    }
    onCreated();
  }

  const blockers = contactCreationBlockers({ name, phone, medium, mediumDetail, stageStatus });
  const listo = blockers.length === 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="nc-dialog-title"
        className="form-dialog-shell my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <header id="nc-dialog-title" className="form-dialog-header">
          <div>
            <h3 className="form-dialog-title">Nuevo {tipo === "cliente" ? "cliente" : "prospecto"}</h3>
            <p className="mt-1 text-sm text-text-2">Registra su ficha o guárdala para completar después.</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-full p-2 text-text-2 transition hover:bg-bg-hover hover:text-text">
            <span aria-hidden="true" className="text-3xl leading-none">×</span>
          </button>
        </header>

        <div className="form-dialog-tabs" role="tablist" aria-label="Secciones del cliente">
          <button type="button" role="tab" aria-controls="nc-panel" aria-selected={activeTab === "basicos"} className="form-dialog-tab" onClick={() => setActiveTab("basicos")}>Datos básicos</button>
          <button type="button" role="tab" aria-controls="nc-panel" aria-selected={activeTab === "seguimiento"} className="form-dialog-tab" onClick={() => setActiveTab("seguimiento")}>Seguimiento</button>
        </div>

        <div id="nc-panel" className="form-dialog-scroll space-y-4" role="tabpanel">
        {activeTab === "basicos" ? <section className="form-dialog-section space-y-5">
          <h4 className="form-dialog-section-title">Información del cliente</h4>
          <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label className="form-dialog-label block" htmlFor="nc-name">
              Nombre
            </label>
            <Input
              id="nc-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ferretería La Central"
            />
          </div>

          <div className="space-y-1.5">
            <label className="form-dialog-label block" htmlFor="nc-phone">
              Teléfono con código de país
            </label>
            <Input
              id="nc-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="52 462 134 9768"
            />
            <p className="text-[11px] text-text-3">
              Escríbelo con espacios si quieres, pero{" "}
              <strong>incluye el código de país</strong> (52 para México). Sin
              él, WhatsApp no lo reconoce como la misma persona que te escriba
              después.
            </p>
          </div>

          <div className="space-y-1.5">
            <label className="form-dialog-label block" htmlFor="nc-tipo">
              Tipo de contacto
            </label>
            <select
              id="nc-tipo"
              value={tipo}
              onChange={(e) => setTipo(e.target.value as "cliente" | "prospecto")}
              className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
              data-contact-tipo
            >
              <option value="cliente">Cliente</option>
              <option value="prospecto">Prospecto</option>
            </select>
          </div>
          </div>
          <p className="form-status--info rounded-xl border px-4 py-3 text-sm">
            La oportunidad se abrirá en el pipeline de {tipo === "cliente" ? "clientes" : "prospectos"}.
          </p>
        </section> : <div className="space-y-5">
          <section className="form-dialog-section space-y-5">
          <h4 className="form-dialog-section-title">Origen y etapa</h4>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="form-dialog-label block" htmlFor="nc-source">
                ¿De dónde salió?
              </label>
              <select
                id="nc-source"
                value={source}
                onChange={(e) => setSource(e.target.value as SourceValue)}
                className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
              >
                {SOURCES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="form-dialog-label block" htmlFor="nc-stage">
                Etapa inicial
              </label>
              <select
                id="nc-stage"
                value={stageId}
                onChange={(e) => setStageId(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
              >
                {stages.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {source === "referido" && (
            <div className="space-y-1.5">
              <label className="form-dialog-label block" htmlFor="nc-referrer">¿Quién lo refirió? (opcional)</label>
              <select
                id="nc-referrer"
                value={referredByContactId}
                onChange={(event) => setReferredByContactId(event.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-card px-3 text-sm"
              >
                <option value="">No especificado</option>
                {referrers.map((contact) => <option key={contact.id} value={contact.id}>{contact.name}</option>)}
              </select>
            </div>
          )}

          <MediumPicker
            idPrefix="nc"
            medium={medium}
            mediumDetail={mediumDetail}
            onChange={(next) => {
              setMedium(next.medium);
              setMediumDetail(next.mediumDetail);
            }}
          />

          {isAdmin && <MemberPicker
            value={assignedUserId}
            onChange={setAssignedUserId}
            label="Responsable del cliente"
            emptyLabel="Sin asignar"
          />}

          <div className="space-y-1.5">
            <label className="form-dialog-label block" htmlFor="nc-notes">
              Notas (opcional)
            </label>
            <Textarea
              id="nc-notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Me lo pasó Juan; tiene taller de motos…"
            />
          </div>
          </section>
        </div>}

        {duplicado && (
          <div className="form-status--warning mx-5 mb-3 rounded-xl border px-4 py-3">
            <p className="text-[13px] text-warning-text">
              Ese teléfono ya es de <strong>{duplicado.name}</strong>. No se creó
              un duplicado.
            </p>
            <Button
              size="sm"
              variant="secondary"
              className="mt-2"
              onClick={() => onOpenExisting(duplicado.id)}
            >
              Abrir su conversación
            </Button>
          </div>
        )}
        {error && <p role="alert" className="form-status--danger mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">{error}</p>}
        {stageStatus === "loading" && (
          <p role="status" className="form-status--info mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">
            Cargando etapas del Pipeline…
          </p>
        )}
        {stageStatus === "failed" && (
          <p role="alert" className="form-status--danger mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">
            No se pudieron cargar las etapas del Pipeline. Verifica tu conexión y{" "}
            <button type="button" className="font-medium underline" onClick={() => void loadStages()}>
              reintenta
            </button>.
          </p>
        )}
        {stageStatus === "empty" && (
          <p className="form-status--warning mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">
            No hay etapas abiertas para este tipo de contacto. Crea una etapa en el Pipeline antes de registrar.
          </p>
        )}
        {blockers.length > 0 && !saving && (
          <div role="status" className="form-status--info mx-5 mb-3 rounded-xl border px-4 py-3 text-sm">
            <p className="font-medium">Para habilitar el alta:</p>
            <ul className="mt-1 list-inside list-disc">
              {blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}
            </ul>
            {(name.trim().length === 0 || phone.replace(/\D/g, "").length < 11) && activeTab === "seguimiento" && (
              <button type="button" className="mt-2 font-medium underline" onClick={() => setActiveTab("basicos")}>
                Ir a Datos básicos
              </button>
            )}
          </div>
        )}
        </div>

        <div className="form-dialog-footer">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="ghost" disabled={saving} onClick={() => void guardar(true)}>
            {saving ? "Guardando…" : "Guardar como borrador"}
          </Button>
          <Button
            disabled={!listo || saving}
            onClick={() => void guardar()}
          >
            {saving ? "Guardando…" : `Crear ${tipo === "cliente" ? "cliente" : "prospecto"}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
