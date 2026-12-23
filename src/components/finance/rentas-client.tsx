"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { LimitedInput } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { MemberPicker } from "@/components/member-picker";
import { formatMoneyCents } from "@/lib/money";
import { ModuleSearch } from "@/components/module-search";
import { matchesAllTerms } from "@/lib/search";
import { useContactTypeLabels } from "@/components/contacts/use-contact-type-labels";

interface Contrato {
  id: string;
  inventoryId: string | null;
  propertyName?: string | null;
  contactId: string | null;
  contactName?: string | null;
  tenantName: string;
  monthlyRent: number;
  deposit: number;
  currency: string;
  startDate: string;
  endDate: string;
  paymentDay: number;
  status: string;
  assignedUserId: string | null;
  assignedUserName?: string | null;
}

type ContactOption = { id: string; name: string; phone: string | null; estado?: "cliente" | "prospecto"; assignedUserId?: string | null };
type PropertyOption = { id: string; name: string; tipo?: "producto" | "inmueble"; caracteristicas: Record<string, string> | null };

interface Cargo {
  id: string;
  rentalContractId: string | null;
  concept: string;
  totalAmount: number;
  paidAmount: number;
  dueDate: string | null;
  status: string;
}

const EMPTY = {
  contactId: "",
  inventoryId: "",
  tenantName: "",
  monthlyRent: "",
  startDate: "",
  endDate: "",
  paymentDay: "1",
  assignedUserId: "",
};

function formatCurrency(amount: number, currency = "MXN"): string {
  return formatMoneyCents(amount, currency) ?? "";
}

function statusVariant(status: string): "success" | "warning" | "secondary" {
  const value = status.toLowerCase();
  if (value.includes("pagado") || value === "pagada") return "success";
  if (value.includes("vencido") || value.includes("mora") || value.includes("atrasado")) return "warning";
  return "secondary";
}

function propertyLabel(property: PropertyOption): string {
  const code = Object.entries(property.caracteristicas ?? {}).find(([key]) => ["código", "codigo", "code"].includes(key.trim().toLowerCase()))?.[1];
  return code ? `${property.name} · ${code}` : property.name;
}

export function RentasClient() {
  const contactTypeLabels = useContactTypeLabels();
  const [contratos, setContratos] = useState<Contrato[]>([]);
  const [cargos, setCargos] = useState<Cargo[]>([]);
  const [contacts, setContacts] = useState<ContactOption[]>([]);
  const [properties, setProperties] = useState<PropertyOption[]>([]);
  const [form, setForm] = useState(EMPTY);
  const [debt, setDebt] = useState({ concept: "", amount: "", dueDate: "", contractId: "", contactId: "" });
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [payingId, setPayingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    const [res, contactsRes, propertiesRes] = await Promise.all([
      fetch("/api/rentas/contratos").catch(() => null),
      fetch("/api/contacts").catch(() => null),
      fetch("/api/catalog?limit=500").catch(() => null),
    ]);
    if (contactsRes?.ok) {
      const data = await contactsRes.json() as { contacts: ContactOption[] };
      setContacts(data.contacts ?? []);
    } else setContacts([]);
    if (propertiesRes?.ok) {
      const data = await propertiesRes.json() as { products: PropertyOption[] };
      setProperties((data.products ?? []).filter((item) => item.tipo === "inmueble"));
    } else setProperties([]);
    if (!res?.ok) {
      setContratos([]);
      setCargos([]);
      return;
    }
    const data = (await res.json()) as { contracts: Contrato[]; charges: Cargo[] };
    setContratos(data.contracts ?? []);
    setCargos(data.charges ?? []);
    setError("");
  }, []);

  useEffect(() => { void refetch(); }, [refetch]);
  useEffect(() => { const q = new URLSearchParams(window.location.search).get("q"); if (q) setSearch(q); }, []);

  async function guardar() {
    setError("");
    const res = await fetch("/api/rentas/contratos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contactId: form.contactId,
        inventoryId: form.inventoryId || null,
        tenantName: form.tenantName.trim(),
        monthlyRent: Math.round(Number(form.monthlyRent) * 100),
        startDate: form.startDate,
        endDate: form.endDate,
        paymentDay: Number(form.paymentDay),
        assignedUserId: form.assignedUserId || null,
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

  async function pagar(cargo: Cargo) {
    const remaining = cargo.totalAmount - cargo.paidAmount;
    if (remaining <= 0) return;
    setPayingId(cargo.id);
    const res = await fetch("/api/charges", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        chargeId: cargo.id,
        monto: remaining,
        metodo: "spei",
        notas: "Aplicado desde Crédito y Balance",
      }),
    }).catch(() => null);
    setPayingId(null);
    if (!res?.ok) {
      setError("No se pudo aplicar el pago.");
      return;
    }
    void refetch();
  }

  async function crearDeuda() {
    if (!debt.concept.trim() || !debt.amount || !debt.dueDate) return;
    setError("");
    const res = await fetch("/api/rentas/cargos", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        concept: debt.concept.trim(),
        amount: Math.round(Number(debt.amount) * 100),
        dueDate: debt.dueDate,
        contractId: debt.contractId || null,
        contactId: debt.contactId || null,
      }),
    }).catch(() => null);
    if (!res?.ok) {
      setError("No se pudo registrar la deuda.");
      return;
    }
    setDebt({ concept: "", amount: "", dueDate: "", contractId: "", contactId: "" });
    void refetch();
  }

  async function eliminar(contractId: string) {
    if (!confirm("¿Eliminar este crédito y todos sus cargos? Esta acción no se puede deshacer.")) return;
    setDeletingId(contractId);
    const res = await fetch(`/api/rentas/contratos/${contractId}`, { method: "DELETE" }).catch(() => null);
    setDeletingId(null);
    if (!res?.ok) {
      setError("No se pudo eliminar el crédito.");
      return;
    }
    void refetch();
  }

  const now = new Date().getTime();
  const facturacionMensual = contratos.reduce((sum, c) => sum + c.monthlyRent, 0);
  const cobranzaRealizada = cargos.reduce((sum, c) => sum + c.paidAmount, 0);
  const mora = cargos.filter((c) => {
    const vencido = c.dueDate ? Date.parse(c.dueDate) < now : false;
    return vencido && c.paidAmount < c.totalAmount;
  });
  const proximos = cargos.filter((c) => {
    if (!c.dueDate) return false;
    const dias = (Date.parse(c.dueDate) - now) / 86_400_000;
    return dias >= 0 && dias <= 60 && c.paidAmount < c.totalAmount;
  });
  const rows = cargos.filter((cargo) => {
    const contrato = contratos.find((c) => c.id === cargo.rentalContractId);
    return matchesAllTerms(search, {
      text: [
        cargo.concept,
        cargo.status,
        cargo.dueDate,
        contrato?.contactName,
        contrato?.tenantName,
        contrato?.propertyName,
        contrato?.assignedUserName,
        contrato?.startDate,
        contrato?.endDate,
        formatCurrency(cargo.totalAmount, contrato?.currency),
      ],
    });
  });
  const destacado = contratos[0] ?? null;

  return (
    <div data-module="rentas" className="space-y-4">
      <div data-credito-kpis className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Cartera activa</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{contratos.length}</p><p className="text-[11px] text-muted-foreground">Contratos vigentes</p></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Facturación mensual</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{formatCurrency(facturacionMensual)}</p><p className="text-[11px] text-muted-foreground">MXN / mes programado</p></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Cobranza realizada</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{formatCurrency(cobranzaRealizada)}</p><p className="text-[11px] text-muted-foreground">Total aplicado</p></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-danger-text">Mora / retraso</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums text-danger-text">{mora.length} ctos</p><p className="text-[11px] text-muted-foreground">{formatCurrency(mora.reduce((s, c) => s + (c.totalAmount - c.paidAmount), 0))} pendiente</p></CardContent></Card>
        <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Próximos vencimientos</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{proximos.length} ctos</p><p className="text-[11px] text-muted-foreground">Próximos 60 días</p></CardContent></Card>
      </div>

      {destacado && (
        <Card data-credito-destacado>
          <CardContent className="flex flex-wrap items-center justify-between gap-3 pt-4">
            <div>
              <Badge variant="success">CONTRATO VIGENTE</Badge>
              <h3 className="mt-2 text-sm font-semibold">{destacado.contactName ?? destacado.tenantName}</h3>
              {destacado.propertyName && <p className="text-xs text-muted-foreground">Propiedad: {destacado.propertyName}</p>}
              <p className="text-xs text-muted-foreground">
                {formatCurrency(destacado.monthlyRent, destacado.currency)} / mes · Día de corte {destacado.paymentDay}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">Responsable: {destacado.assignedUserName ?? "Sin asignar"}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { window.location.href = "/api/finances/balance?format=pdf"; }}>Recibo</Button>
              <Button onClick={() => { const cargo = cargos.find((c) => c.rentalContractId === destacado.id); if (cargo) void pagar(cargo); }}>
                Aplicar pago directo
              </Button>
              <Button variant="destructive" disabled={deletingId === destacado.id} onClick={() => void eliminar(destacado.id)}>
                {deletingId === destacado.id ? "Eliminando…" : "Eliminar crédito"}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card data-credito-nueva-deuda>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Nueva deuda de crédito</CardTitle>
          <CardDescription>Carga un cargo manual con su fecha de pago.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="space-y-1.5">
            <Label htmlFor="deuda-contacto">Cliente o prospecto</Label>
            <select id="deuda-contacto" value={debt.contactId} onChange={(e) => setDebt((d) => {
              const contactId = e.target.value;
              const linkedContract = contratos.find((contract) => contract.id === d.contractId);
              return { ...d, contactId, contractId: linkedContract?.contactId === contactId ? d.contractId : "" };
            })} className="h-9 w-full rounded-md border bg-card px-2 text-sm">
              <option value="">Selecciona un cliente/prospecto</option>
              {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} · {contact.estado === "cliente" ? contactTypeLabels.cliente : contactTypeLabels.prospecto}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deuda-concepto">Concepto</Label>
            <LimitedInput id="deuda-concepto" limit={PDF_TEXT_LIMITS.financeConcept} value={debt.concept} onChange={(e) => setDebt((d) => ({ ...d, concept: e.target.value }))} placeholder="Ej. Pago de seguro" />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deuda-monto">Monto</Label>
            <Input id="deuda-monto" type="number" min="0" step="0.01" value={debt.amount} onChange={(e) => setDebt((d) => ({ ...d, amount: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deuda-fecha">Fecha de pago</Label>
            <Input id="deuda-fecha" type="date" value={debt.dueDate} onChange={(e) => setDebt((d) => ({ ...d, dueDate: e.target.value }))} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="deuda-contrato">Contrato (opcional)</Label>
            <select id="deuda-contrato" value={debt.contractId} onChange={(e) => {
              const contractId = e.target.value;
              const contract = contratos.find((item) => item.id === contractId);
              setDebt((d) => ({ ...d, contractId, contactId: contract?.contactId ?? d.contactId }));
            }} className="h-9 w-full rounded-md border bg-card px-2 text-sm">
              <option value="">Sin contrato</option>
              {contratos.map((contrato) => (
                <option key={contrato.id} value={contrato.id}>{contrato.contactName ?? contrato.tenantName} · {contrato.propertyName ?? "Sin propiedad"}</option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <Button className="w-full" onClick={() => void crearDeuda()} disabled={!debt.contactId && !debt.contractId || !debt.concept.trim() || !debt.amount || !debt.dueDate}>
              Registrar deuda
            </Button>
          </div>
        </CardContent>
      </Card>

      {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}

      <div data-credito-filtros className="rounded-xl border p-3">
        <ModuleSearch
          value={search}
          onChange={setSearch}
          placeholder="Buscar crédito, arrendatario, propiedad, estado o fecha…"
          resultCount={rows.length}
        />
        <div className="mt-2 flex justify-end">
        <Button variant="ghost" size="sm" onClick={() => { window.location.href = "/api/catalog/export"; }}>Exportar CSV</Button>
        </div>
      </div>

      <div data-rentas-historial className="overflow-x-auto rounded-xl border">
        <table className="w-full text-sm">
          <thead className="kicker text-left">
            <tr>
              <th className="px-3 py-2 font-medium">Inmueble / código</th>
              <th className="px-3 py-2 font-medium">Arrendatario / contacto</th>
              <th className="px-3 py-2 font-medium">Responsable</th>
              <th className="px-3 py-2 font-medium">Renta mensual</th>
              <th className="px-3 py-2 font-medium">Día corte</th>
              <th className="px-3 py-2 font-medium">Estado del mes</th>
              <th className="px-3 py-2 font-medium">Vigencia</th>
              <th className="px-3 py-2 font-medium">Acciones</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((cargo) => {
              const contrato = contratos.find((c) => c.id === cargo.rentalContractId);
              return (
                <tr key={cargo.id} data-renta-id={cargo.id} className="border-t align-top">
                  <td className="px-3 py-2">{contrato?.propertyName ?? cargo.concept}</td>
                  <td className="px-3 py-2">{contrato?.contactName ?? contrato?.tenantName ?? "—"}</td>
                  <td className="px-3 py-2">{contrato?.assignedUserName ?? "Sin asignar"}</td>
                  <td className="px-3 py-2 tabular-nums">{formatCurrency(cargo.totalAmount, contrato?.currency)}</td>
                  <td className="px-3 py-2 tabular-nums">{contrato?.paymentDay ?? "—"}</td>
                  <td className="px-3 py-2"><Badge variant={statusVariant(cargo.status)}>{cargo.status}</Badge></td>
                  <td className="px-3 py-2 text-xs text-muted-foreground">
                    {contrato ? `${contrato.startDate} — ${contrato.endDate}` : cargo.dueDate?.slice(0, 10) ?? "—"}
                  </td>
                  <td className="px-3 py-2">
                    <Button size="sm" variant="outline" disabled={payingId === cargo.id || cargo.paidAmount >= cargo.totalAmount} onClick={() => void pagar(cargo)}>
                      {payingId === cargo.id ? "Aplicando…" : "Aplicar pago"}
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Card data-rentas-form>
        <CardHeader>
          <CardTitle>Nuevo crédito</CardTitle>
          <CardDescription>Cada mensualidad se registra como cuenta por cobrar y aparece en el balance al pagarse.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="renta-contacto">Cliente o prospecto</Label>
            <select id="renta-contacto" value={form.contactId} onChange={(e) => {
              const contact = contacts.find((item) => item.id === e.target.value);
              setForm((f) => ({ ...f, contactId: e.target.value, tenantName: contact?.name ?? "", assignedUserId: contact?.assignedUserId ?? "" }));
            }} className="h-9 w-full min-w-0 truncate rounded-md border border-input bg-card px-2 text-sm">
              <option value="">Seleccionar cliente…</option>
              {contacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.name} · {contact.estado === "cliente" ? contactTypeLabels.cliente : contactTypeLabels.prospecto}{contact.phone ? ` · ${contact.phone}` : ""}</option>)}
            </select>
          </div>
          <MemberPicker
            value={form.assignedUserId || null}
            onChange={(assignedUserId) => setForm((f) => ({ ...f, assignedUserId: assignedUserId ?? "" }))}
            label="Responsable del crédito"
            emptyLabel="Sin asignar"
          />
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor="renta-propiedad">Propiedad</Label>
            <select id="renta-propiedad" value={form.inventoryId} onChange={(e) => setForm((f) => ({ ...f, inventoryId: e.target.value }))} className="h-9 w-full min-w-0 truncate rounded-md border border-input bg-card px-2 text-sm">
              <option value="">Sin propiedad</option>
              {properties.map((property) => <option key={property.id} value={property.id}>{propertyLabel(property)}</option>)}
            </select>
          </div>
          <div className="min-w-0 space-y-1.5"><Label htmlFor="renta-mensualidad">Renta mensual</Label><Input id="renta-mensualidad" type="number" min="0" step="0.01" value={form.monthlyRent} onChange={(e) => setForm((f) => ({ ...f, monthlyRent: e.target.value }))} /></div>
          <div className="min-w-0 space-y-1.5"><Label htmlFor="renta-inicio">Inicio</Label><Input id="renta-inicio" type="date" value={form.startDate} onChange={(e) => setForm((f) => ({ ...f, startDate: e.target.value }))} /></div>
          <div className="min-w-0 space-y-1.5"><Label htmlFor="renta-fin">Fin</Label><Input id="renta-fin" type="date" value={form.endDate} onChange={(e) => setForm((f) => ({ ...f, endDate: e.target.value }))} /></div>
          <div className="sm:col-span-2 lg:col-span-3"><Button className="w-full sm:w-auto" onClick={() => void guardar()} disabled={!form.contactId || !form.monthlyRent || !form.startDate || !form.endDate}>Crear crédito</Button></div>
        </CardContent>
      </Card>
    </div>
  );
}
