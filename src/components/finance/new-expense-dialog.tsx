"use client";

import { useEffect, useState } from "react";
import { ContactNameField } from "@/components/contact-picker";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StepDialog } from "@/components/ui/step-dialog";
import { zonedDateInput } from "@/lib/dates";
import { CurrencyField, Field, FIELD_CLASS, MoreOptions, PAYMENT_METHODS, SELECT_CLASS } from "./form-dialog";

const CATEGORIES = ["Publicidad", "Operaciones", "Salarios", "Servicios", "Otros"].map((value) => ({ value, label: value }));

interface NewExpenseDialogProps {
  onClose: () => void;
  /** Regresa a elegir qué registrar. */
  onBack?: () => void;
  onSaved: () => void;
  timezone?: string;
  /** Al abrirse desde un expediente, el gasto queda ligado a él y no se pregunta. */
  expediente?: { id: string; title: string };
}

export function NewExpenseDialog({ onClose, onBack, onSaved, timezone, expediente }: NewExpenseDialogProps) {
  const [descripcion, setDescripcion] = useState("");
  const [categoria, setCategoria] = useState("Operaciones");
  const [monto, setMonto] = useState("");
  const [currency, setCurrency] = useState("MXN");
  const [metodo, setMetodo] = useState("Efectivo");
  const [proveedor, setProveedor] = useState("");
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Mismo criterio que el pago: el día del negocio, no el día UTC del contenedor.
  const [fecha, setFecha] = useState(() => zonedDateInput(new Date(), timezone));
  const [referencia, setReferencia] = useState("");
  const [expedienteId, setExpedienteId] = useState(expediente?.id ?? "");
  const [expedientes, setExpedientes] = useState<{ id: string; title: string }[]>(expediente ? [expediente] : []);

  useEffect(() => {
    if (expediente) return;
    void (async () => {
      const res = await fetch("/api/expedientes").catch(() => null);
      if (!res?.ok) return;
      const data = await res.json() as { dossiers?: { id: string; title: string }[] };
      setExpedientes((data.dossiers ?? []).sort((a, b) => a.title.localeCompare(b.title)));
    })();
  }, [expediente]);

  async function handleSave() {
    if (!descripcion.trim() || !monto || Number(monto) <= 0) return;
    setSaving(true);
    setError("");
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fecha: new Date(`${fecha}T12:00:00Z`).toISOString(),
        referencia,
        descripcion: descripcion.trim(),
        categoria,
        monto: Math.round(Number(monto) * 100),
        currency,
        metodo,
        proveedor: proveedor.trim() || undefined,
        notas: notas.trim() || undefined,
        expedienteId: expedienteId || undefined,
      }),
    }).catch(() => null);
    setSaving(false);
    if (res?.ok) onSaved();
    else setError((await res?.json().catch(() => null))?.error?.message ?? "No se pudo registrar el gasto");
  }

  return (
    <StepDialog
      title="Agregar gasto"
      busy={saving}
      error={error}
      onSubmit={() => void handleSave()}
      onClose={onClose}
      onBack={onBack}
      steps={[
        {
          title: "¿En qué se gastó?",
          check: () => descripcion.trim() ? null : "Escribe en qué se gastó.",
          content: <>
            <div className="space-y-1.5">
              <Label htmlFor="expense-descripcion">Descripción</Label>
              <LimitedInput
                limit={PDF_TEXT_LIMITS.financeConcept}
                id="expense-descripcion"
                className={FIELD_CLASS}
                placeholder="Ej. Recibo de luz"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-categoria">Categoría</Label>
              <ChoiceField
                id="expense-categoria"
                label="Categoría"
                value={categoria}
                onChange={setCategoria}
                options={CATEGORIES}
                className={SELECT_CLASS}
              />
            </div>
          </>,
        },
        {
          title: "¿Cuánto y cómo se pagó?",
          hint: descripcion.trim() && `${descripcion.trim()} · ${categoria}`,
          check: () => Number(monto) > 0 ? fecha ? null : "Elige la fecha del gasto." : "Escribe cuánto se gastó.",
          content: <>
            <div className="space-y-1.5">
              <Label htmlFor="expense-monto">Monto</Label>
              <NumberInput id="expense-monto" className={FIELD_CLASS} min={0} placeholder="0.00" value={monto} onValueChange={setMonto} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="expense-metodo">Método de pago</Label>
              <ChoiceField id="expense-metodo" label="Método de pago" value={metodo} onChange={setMetodo} options={PAYMENT_METHODS} className={SELECT_CLASS} />
            </div>
            <Field label="Fecha"><Input className={FIELD_CLASS} type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></Field>
            <CurrencyField value={currency} onChange={setCurrency} />
            <MoreOptions>
              <div className="space-y-1.5">
                <Label htmlFor="expense-proveedor">Proveedor</Label>
                <ContactNameField
                  id="expense-proveedor"
                  label="Proveedor"
                  placeholder="Opcional"
                  value={proveedor}
                  onChange={(name) => setProveedor(name.slice(0, 255))}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-expediente">Expediente</Label>
                <select
                  id="expense-expediente"
                  value={expedienteId}
                  disabled={Boolean(expediente)}
                  onChange={(e) => setExpedienteId(e.target.value)}
                  className={SELECT_CLASS}
                >
                  <option value="">Gasto general, sin expediente</option>
                  {expedientes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
                </select>
              </div>
              <Field label="Referencia"><Input className={FIELD_CLASS} placeholder="Opcional" value={referencia} onChange={(e) => setReferencia(e.target.value)} /></Field>
              <div className="space-y-1.5">
                <Label htmlFor="expense-notas">Notas</Label>
                <Textarea id="expense-notas" rows={3} placeholder="Opcional" value={notas} onChange={(e) => setNotas(e.target.value)} />
              </div>
            </MoreOptions>
          </>,
        },
      ]}
    />
  );
}
