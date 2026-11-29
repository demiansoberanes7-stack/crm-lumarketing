"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
      setError("No se pudo cargar el historial de créditos.");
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
      setError(data?.error?.message ?? "No se pudo guardar el crédito.");
      return;
    }
    setForm(EMPTY);
    void refetch();
  }

  return (
    <div data-module="rentas" className="grid gap-4 lg:grid-cols-2">
      <Card data-rentas-form>
        <CardHeader>
          <CardTitle>Nuevo crédito</CardTitle>
          <CardDescription>
            Cada mensualidad se registra como cuenta por cobrar y aparece en el balance al pagarse.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="renta-inquilino">Inquilino</Label>
            <Input
              id="renta-inquilino"
              value={form.tenantName}
              onChange={(event) => setForm((f) => ({ ...f, tenantName: event.target.value }))}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="renta-mensualidad">Renta mensual</Label>
            <Input
              id="renta-mensualidad"
              type="number"
              min="0"
              step="0.01"
              value={form.monthlyRent}
              onChange={(event) => setForm((f) => ({ ...f, monthlyRent: event.target.value }))}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="renta-inicio">Inicio</Label>
              <Input
                id="renta-inicio"
                type="date"
                value={form.startDate}
                onChange={(event) => setForm((f) => ({ ...f, startDate: event.target.value }))}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="renta-fin">Fin</Label>
              <Input
                id="renta-fin"
                type="date"
                value={form.endDate}
                onChange={(event) => setForm((f) => ({ ...f, endDate: event.target.value }))}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="renta-dia">Día de pago</Label>
            <Input
              id="renta-dia"
              type="number"
              min="1"
              max="31"
              value={form.paymentDay}
              onChange={(event) => setForm((f) => ({ ...f, paymentDay: event.target.value }))}
            />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button
            onClick={() => void guardar()}
            disabled={!form.tenantName || !form.monthlyRent || !form.startDate || !form.endDate}
          >
            Crear crédito
          </Button>
        </CardContent>
      </Card>

      <Card data-rentas-historial>
        <CardHeader>
          <CardTitle>Historial de créditos</CardTitle>
          <CardDescription>Contratos registrados y su estado actual.</CardDescription>
        </CardHeader>
        <CardContent>
          {contratos.length === 0 ? (
            <p className="text-sm text-muted-foreground">Sin contratos registrados.</p>
          ) : (
            <ul className="space-y-2">
              {contratos.map((contrato) => (
                <li key={contrato.id} data-renta-id={contrato.id} className="rounded-lg border px-3 py-2">
                  <p className="text-sm font-medium">{contrato.tenantName}</p>
                  <p className="text-xs text-muted-foreground">
                    {(contrato.monthlyRent / 100).toLocaleString("es-MX")} {contrato.currency} / mes
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {contrato.startDate} — {contrato.endDate} · {contrato.status}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
