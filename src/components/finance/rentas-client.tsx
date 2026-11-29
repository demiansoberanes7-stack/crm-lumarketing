"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface Contrato {
  id: string;
  tenantName: string;
  monthlyRent: number;
  currency: string;
  startDate: string;
  endDate: string;
  status: string;
}

const EMPTY = {
  tenantName: "",
  monthlyRent: "",
  startDate: "",
  endDate: "",
  paymentDay: "1",
};

export function RentasClient() {
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState("");

  const refetch = useCallback(async () => {
    const res = await fetch("/api/rentas/contratos").catch(() => null);
    if (!res?.ok) {
      setError("No se pudo cargar el historial de rentas.");
      return;
    }
    const data = (await res.json()) as { contracts: Contrato[] };
    setContratos(data.contracts ?? []);
    setError("");
  }, []);

  useEffect(() => { void refetch(); }, [refetch]);

  async function guardar() {
    setError("");
    const res = await fetch("/api/rentas/contratos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        tenantName: form.tenantName.trim(),
        monthlyRent: Math.round(Number(form.monthlyRent) * 100),
        startDate: form.startDate,
        endDate: form.endDate,
        paymentDay: Number(form.paymentDay),
      }),
    });
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudo guardar la renta.");
      return;
    }
    setForm(EMPTY);
    void refetch();
  }

  return (
    <div data-module="rentas">
      <div data-rentas-form>
        <Label htmlFor="renta-inquilino">Inquilino</Label>
        <Input
          id="renta-inquilino"
          value={form.tenantName}
          onChange={(event) => setForm((f) => ({ ...f, tenantName: event.target.value }))}
        />
        <Label htmlFor="renta-mensualidad">Renta mensual</Label>
        <Input
          id="renta-mensualidad"
          type="number"
          min="0"
          step="0.01"
          value={form.monthlyRent}
          onChange={(event) => setForm((f) => ({ ...f, monthlyRent: event.target.value }))}
        />
        <Label htmlFor="renta-inicio">Inicio</Label>
        <Input
          id="renta-inicio"
          type="date"
          value={form.startDate}
          onChange={(event) => setForm((f) => ({ ...f, startDate: event.target.value }))}
        />
        <Label htmlFor="renta-fin">Fin</Label>
        <Input
          id="renta-fin"
          type="date"
          value={form.endDate}
          onChange={(event) => setForm((f) => ({ ...f, endDate: event.target.value }))}
        />
        <Label htmlFor="renta-dia">Día de pago</Label>
        <Input
          id="renta-dia"
          type="number"
          min="1"
          max="31"
          value={form.paymentDay}
          onChange={(event) => setForm((f) => ({ ...f, paymentDay: event.target.value }))}
        />
        <Button onClick={() => void guardar()} disabled={!form.tenantName || !form.monthlyRent || !form.startDate || !form.endDate}>
          Crear contrato
        </Button>
        {error && <p role="alert">{error}</p>}
      </div>

      <div data-rentas-historial>
        {contratos.length === 0 ? (
          <p>Sin contratos de renta.</p>
        ) : (
          contratos.map((contrato) => (
            <article key={contrato.id} data-renta-id={contrato.id}>
              <h3>{contrato.tenantName}</h3>
              <p>{(contrato.monthlyRent / 100).toLocaleString("es-MX")} {contrato.currency} / mes</p>
              <p>{contrato.startDate} — {contrato.endDate}</p>
              <p>{contrato.status}</p>
            </article>
          ))
        )}
      </div>
    </div>
  );
}
