"use client";

import { useCallback, useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { Calculator, CheckCircle, Link2, Receipt, RotateCcw, Unlink } from "lucide-react";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { RegisterDialog, type RegisterOption } from "@/components/ui/register-options";
import { NewExpenseDialog } from "@/components/finance/new-expense-dialog";
import { cn } from "@/lib/utils";
import { formatMoneyCents, parseMoneyToCents } from "@/lib/money";
import type { ExpedienteBalance } from "@/lib/expediente-balance";

type Gasto = { id: string; descripcion: string; categoria: string; proveedor: string | null; monto: number; fecha: string };
type Balance = ExpedienteBalance & { status: string; currency: string; gastos: Gasto[] };

const EXPENSE_OPTIONS: RegisterOption<"nuevo" | "existente">[] = [
  { id: "nuevo", icon: Receipt, label: "No, es un gasto nuevo", description: "Se captura aquí y también aparece en Contabilidad." },
  { id: "existente", icon: Link2, label: "Sí, usar uno de Contabilidad", description: "Se suma a este expediente sin volver a escribirlo." },
];

/** Las fechas de gasto se guardan al mediodía UTC de su día: se leen en UTC para no moverlas. */
function fechaCorta(value: string): string {
  return new Date(value).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function BalanceCard({ expedienteId, title, onChanged }: { expedienteId: string; title: string; onChanged: () => void }) {
  const base = `/api/expedientes/${encodeURIComponent(expedienteId)}/balance`;
  const [balance, setBalance] = useState<Balance | null>(null);
  const [ganancia, setGanancia] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [register, setRegister] = useState<"menu" | "nuevo" | null>(null);
  const [libres, setLibres] = useState<Gasto[] | null>(null);
  const [elegido, setElegido] = useState("");

  const load = useCallback(async () => {
    const res = await fetch(base).catch(() => null);
    if (!res?.ok) {
      setError("No se pudo leer el balance del expediente.");
      return null;
    }
    const data = await res.json() as Balance;
    setBalance(data);
    return data;
  }, [base]);

  useEffect(() => {
    void load().then((data) => {
      if (data) setGanancia(data.gananciaCents === null ? "" : (data.gananciaCents / 100).toFixed(2));
    });
  }, [load]);

  async function send(url: string, method: string, body?: unknown): Promise<boolean> {
    setSaving(true);
    setError("");
    const res = await fetch(url, {
      method,
      headers: { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar el balance.");
      setSaving(false);
      return false;
    }
    await load();
    setSaving(false);
    onChanged();
    return true;
  }

  const gananciaCents = ganancia.trim() ? parseMoneyToCents(ganancia) : null;
  const gananciaInvalida = ganancia.trim() !== "" && (gananciaCents === null || gananciaCents < 0);
  const sinGuardar = balance !== null && !gananciaInvalida && gananciaCents !== balance.gananciaCents;

  async function guardarGanancia() {
    if (!sinGuardar || saving) return;
    if (await send(base, "PATCH", { gananciaCents })) {
      setGanancia(gananciaCents === null ? "" : (gananciaCents / 100).toFixed(2));
    }
  }

  async function abrirLibres() {
    setError("");
    const res = await fetch(`${base}/gastos`).catch(() => null);
    if (!res?.ok) {
      setError("No se pudieron leer los gastos de Contabilidad.");
      return;
    }
    setElegido("");
    setLibres((await res.json() as { gastos: Gasto[] }).gastos);
  }

  async function ligar() {
    if (elegido && await send(`${base}/gastos`, "POST", { expenseId: elegido })) setLibres(null);
  }

  if (!balance) {
    return (
      <div className="rounded-xl border bg-card p-4 text-sm text-muted-foreground" data-expediente-balance>
        {error ? <p role="alert" className="text-danger-text">{error}</p> : "Cargando balance…"}
      </div>
    );
  }

  const dinero = (cents: number) => formatMoneyCents(cents, balance.currency) ?? "";
  const cerrado = balance.status === "cerrado";
  const utilidad = balance.utilidadCents;

  return (
    <section data-expediente-balance aria-labelledby="expediente-balance-titulo" className="rounded-xl border bg-card p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Calculator className="h-4 w-4 text-brand-text" />
          <h3 id="expediente-balance-titulo" className="text-sm font-semibold">Balance de la negociación</h3>
        </div>
        <Button size="sm" variant="outline" disabled={saving} onClick={() => void send(base, "PATCH", cerrado ? { status: "abierto" } : { status: "cerrado", ...(sinGuardar ? { gananciaCents } : {}) })}>
          {cerrado ? <RotateCcw className="mr-2 h-4 w-4" /> : <CheckCircle className="mr-2 h-4 w-4" />}
          {cerrado ? "Reabrir negociación" : "Cerrar negociación"}
        </Button>
      </div>

      <p className="mb-3 text-sm text-text-2">{cerrado ? "La ganancia está registrada como ingreso en Contabilidad. Al reabrir se retira." : "Al cerrar, la ganancia se registra como ingreso en Contabilidad."}</p>
      {error && <p role="alert" className="mb-3 rounded-lg border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

      <form className="flex flex-wrap items-end gap-2" onSubmit={(event) => { event.preventDefault(); void guardarGanancia(); }}>
        <div className="min-w-48 flex-1 space-y-1 sm:max-w-xs">
          <label className="text-xs text-muted-foreground" htmlFor="expediente-ganancia">Cuánto se ganará ({balance.currency})</label>
          <NumberInput
            id="expediente-ganancia"
            placeholder="Ej. 85,000.00"
            value={ganancia}
            aria-invalid={gananciaInvalida}
            onValueChange={setGanancia}
          />
        </div>
        <Button type="submit" size="sm" disabled={!sinGuardar || saving}>Guardar ganancia</Button>
      </form>
      {gananciaInvalida && <p className="mt-1 text-xs text-danger-text">Escribe un monto de cero en adelante.</p>}

      <div className="mt-5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-medium">Gastos</h4>
          <div className="flex flex-wrap gap-2">
            {libres && <Button size="sm" variant="ghost" onClick={() => setLibres(null)}>Cancelar</Button>}
            <AddButton variant="outline" onClick={() => setRegister("menu")}>Agregar gasto</AddButton>
          </div>
        </div>

        {libres && (
          <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-dashed p-3">
            {libres.length === 0 ? (
              <p className="text-sm text-muted-foreground">Todos los gastos de Contabilidad ya están en un expediente.</p>
            ) : (
              <>
                <select
                  aria-label="Gasto de Contabilidad"
                  value={elegido}
                  onChange={(event) => setElegido(event.target.value)}
                  className="h-9 min-w-0 flex-1 basis-56 rounded-md border border-input bg-background px-3 text-sm"
                >
                  <option value="">Elige un gasto</option>
                  {libres.map((gasto) => (
                    <option key={gasto.id} value={gasto.id}>{fechaCorta(gasto.fecha)} · {gasto.descripcion} · {dinero(gasto.monto)}</option>
                  ))}
                </select>
                <Button size="sm" disabled={!elegido || saving} onClick={() => void ligar()}>Sumar al expediente</Button>
              </>
            )}
          </div>
        )}

        {balance.gastos.length === 0 ? (
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">Sin gastos. Los que agregues aquí también aparecen en Contabilidad.</p>
        ) : (
          <ul className="divide-y">
            {balance.gastos.map((gasto) => (
              <li key={gasto.id} className="flex items-center gap-3 py-2 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="block break-words font-medium">{gasto.descripcion}</span>
                  <DataFields layout="lines" className="mt-0.5" items={[
                    { label: "Fecha", value: fechaCorta(gasto.fecha) },
                    gasto.categoria && { label: "Categoría", value: gasto.categoria },
                    gasto.proveedor && { label: "Proveedor", value: gasto.proveedor },
                  ]} />
                </span>
                <span className="shrink-0 tabular-nums">−{dinero(gasto.monto)}</span>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void send(`${base}/gastos?expenseId=${encodeURIComponent(gasto.id)}`, "DELETE")}
                  aria-label={`Quitar ${gasto.descripcion} de este expediente`}
                  title="Quitar de este expediente (se conserva en Contabilidad)"
                  className="shrink-0 rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Unlink className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <dl className="mt-4 space-y-1.5 border-t pt-4 text-sm tabular-nums" aria-live="polite">
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Ganancia</dt>
          <dd>{balance.gananciaCents === null ? "Sin capturar" : dinero(balance.gananciaCents)}</dd>
        </div>
        <div className="flex justify-between gap-3">
          <dt className="text-muted-foreground">Total de gastos</dt>
          <dd>−{dinero(balance.gastosCents)}</dd>
        </div>
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 border-t pt-2">
          <dt className="font-semibold">{cerrado ? "Utilidad final" : "Utilidad estimada"}</dt>
          <dd data-expediente-utilidad className={cn("text-xl font-semibold", utilidad !== null && (utilidad < 0 ? "text-danger-text" : "text-success-text"))}>
            {utilidad === null ? <span className="text-sm font-normal text-muted-foreground">Captura cuánto se ganará</span> : dinero(utilidad)}
            {balance.margen !== null && <span className="ml-2 text-xs font-normal text-muted-foreground">{balance.margen}% de la ganancia</span>}
          </dd>
        </div>
      </dl>

      {register === "menu" && (
        <RegisterDialog
          title="Agregar gasto"
          question="¿Ya lo tienes en Contabilidad?"
          options={EXPENSE_OPTIONS}
          onPick={(id) => { if (id === "nuevo") return setRegister("nuevo"); setRegister(null); void abrirLibres(); }}
          onClose={() => setRegister(null)}
        />
      )}
      {register === "nuevo" && (
        <NewExpenseDialog
          expediente={{ id: expedienteId, title }}
          onClose={() => setRegister(null)}
          onBack={() => setRegister("menu")}
          onSaved={() => { setRegister(null); void load(); onChanged(); }}
        />
      )}
    </section>
  );
}
