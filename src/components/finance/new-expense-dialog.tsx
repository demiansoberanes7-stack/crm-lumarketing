"use client";

import { useEffect, useState } from "react";
import { ContactNameField } from "@/components/contact-picker";
import { Button } from "@/components/ui/button";
import { ChoiceField } from "@/components/ui/choice-field";
import { Input } from "@/components/ui/input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { zonedDateInput } from "@/lib/dates";

interface NewExpenseDialogProps {
  onClose: () => void;
  onSaved: () => void;
  timezone?: string;
  /** Al abrirse desde un expediente, el gasto queda ligado a él y no se pregunta. */
  expediente?: { id: string; title: string };
}

export function NewExpenseDialog({ onClose, onSaved, timezone, expediente }: NewExpenseDialogProps) {
  const [descripcion, setDescripcion] = useState("");
  const [categoria, setCategoria] = useState("Operaciones");
  const [monto, setMonto] = useState("");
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
    const res = await fetch("/api/expenses", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        fecha: new Date(`${fecha}T12:00:00Z`).toISOString(),
        referencia,
        descripcion: descripcion.trim(),
        categoria,
        monto: Math.round(Number(monto) * 100),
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
    <div
      className="sheet-overlay fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-overlay p-4 sm:items-center"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Registrar gasto"
        className="form-dialog-shell my-auto max-w-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="form-dialog-header"><h3 className="form-dialog-title">Registrar gasto</h3></header>
        <div className="form-dialog-scroll">
        <section className="form-dialog-section space-y-4">
          <h4 className="form-dialog-section-title">Información del gasto</h4>
          <div className="grid gap-4 sm:grid-cols-2">
          {error && <p role="alert" className="form-status--danger rounded-xl border px-4 py-3 sm:col-span-2">{error}</p>}
          <label className="block">Fecha<Input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
          <label className="block">Referencia<Input value={referencia} onChange={(e) => setReferencia(e.target.value)} /></label>
          <div className="space-y-1.5">
            <Label htmlFor="expense-descripcion">Descripción</Label>
            <LimitedInput
              limit={PDF_TEXT_LIMITS.financeConcept}
              id="expense-descripcion"
              placeholder="Concepto del gasto"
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
              onChange={(next) => setCategoria(next)}
              options={[
                { value: "Publicidad", label: "Publicidad" },
                { value: "Operaciones", label: "Operaciones" },
                { value: "Salarios", label: "Salarios" },
                { value: "Servicios", label: "Servicios" },
                { value: "Otros", label: "Otros" },
              ]}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-monto">Monto (MXN)</Label>
            <Input
              id="expense-monto"
              type="number"
              min="0"
              step="0.01"
              placeholder="0.00"
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-metodo">Método de pago</Label>
            <ChoiceField
              id="expense-metodo"
              label="Método de pago"
              value={metodo}
              onChange={(next) => setMetodo(next)}
              options={[
                { value: "Efectivo", label: "Efectivo" },
                { value: "Transferencia", label: "Transferencia" },
                { value: "Tarjeta", label: "Tarjeta" },
                { value: "Depósito", label: "Depósito" },
              ]}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
            />
          </div>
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
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="expense-expediente">Expediente</Label>
            <select
              id="expense-expediente"
              value={expedienteId}
              disabled={Boolean(expediente)}
              onChange={(e) => setExpedienteId(e.target.value)}
              className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm"
            >
              <option value="">Gasto general, sin expediente</option>
              {expedientes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-notas">Notas</Label>
            <Textarea
              id="expense-notas"
              rows={3}
              placeholder="Opcional"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </div>
          </div>
        </section>
        </div>
        <div className="form-dialog-footer">
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!descripcion.trim() || !monto || Number(monto) <= 0 || saving} onClick={() => void handleSave()}>
            Guardar
          </Button>
        </div>
      </div>
    </div>
  );
}
