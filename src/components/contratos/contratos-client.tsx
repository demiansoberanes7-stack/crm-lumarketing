"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileSignature, Save, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { renderContratoCorretaje } from "@/server/contratos/plantilla-corretaje";

type Contacto = {
  id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  rfc?: string | null;
  address?: string | null;
  birthDate?: string | null;
  birthPlace?: string | null;
  occupation?: string | null;
  maritalStatus?: string | null;
};

type ContratoGuardado = {
  id: string;
  title: string;
  template: string;
  campos: Record<string, string>;
  createdAt: string;
};

type Empresa = {
  companyName?: string | null;
  rfc?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
};

type Formulario = {
  contratante: string;
  rfcContratante: string;
  telefono: string;
  direccion: string;
  nacimiento: string;
  lugarNacimiento: string;
  ocupacion: string;
  estadoCivil: string;
  contratista: string;
  rfcContratista: string;
  objeto: string;
  monto: string;
  moneda: string;
  inicio: string;
  fin: string;
  clausulas: string;
};

const VACIO: Formulario = {
  contratante: "",
  rfcContratante: "",
  telefono: "",
  direccion: "",
  nacimiento: "",
  lugarNacimiento: "",
  ocupacion: "",
  estadoCivil: "",
  contratista: "",
  rfcContratista: "",
  objeto: "",
  monto: "",
  moneda: "MXN",
  inicio: "",
  fin: "",
  clausulas: "",
};

export function ContratosClient() {
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [form, setForm] = useState<Formulario>(VACIO);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [contactoId, setContactoId] = useState<string | null>(null);
  const [guardados, setGuardados] = useState<ContratoGuardado[]>([]);

  const cargarGuardados = useCallback(() => {
    void fetch("/api/contratos").then((r) => r.ok ? r.json() : null).then((d: { contracts?: ContratoGuardado[] } | null) => setGuardados(d?.contracts ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    cargarGuardados();
    void fetch("/api/contacts").then((r) => r.ok ? r.json() : null).then((d: { contacts?: Contacto[] } | null) => setContactos(d?.contacts ?? [])).catch(() => {});
    void fetch("/api/settings/business").then((r) => r.ok ? r.json() : null).then((d: { settings?: Empresa } | null) => {
      const empresa = d?.settings;
      if (!empresa) return;
      setForm((actual) => ({
        ...actual,
        contratista: empresa.companyName ?? actual.contratista,
        rfcContratista: empresa.rfc ?? actual.rfcContratista,
      }));
    }).catch(() => {});
  }, [cargarGuardados]);

  function actualizar(campo: keyof Formulario, valor: string) {
    setForm((actual) => ({ ...actual, [campo]: valor }));
  }

  function elegirContacto(contacto: Contacto) {
    const notas = contacto.notes ?? "";
    const rfc = contacto.rfc || notas.match(/\bRFC[:\s]*([A-ZÑ&0-9]{12,13})\b/i)?.[1] || "";
    const direccion = contacto.address || notas.split(/\n/).find((linea) => /direcci[oó]n|domicilio/i.test(linea))?.replace(/^[^:：-]*[：:-]\s*/, "") || "";
    setContactoId(contacto.id);
    setForm((actual) => ({
      ...actual,
      contratante: contacto.name,
      telefono: contacto.phone ?? "",
      rfcContratante: rfc,
      direccion,
      nacimiento: contacto.birthDate ?? "",
      lugarNacimiento: contacto.birthPlace ?? "",
      ocupacion: contacto.occupation ?? "",
      estadoCivil: contacto.maritalStatus ?? "",
    }));
    setMensaje(`Datos de ${contacto.name} cargados en el contrato.`);
  }

  const campos = useMemo(() => ({
    CORREDORA: form.contratista,
    RFC_CORREDORA: form.rfcContratista,
    COMPRADOR: form.contratante,
    RFC_COMPRADOR: form.rfcContratante,
    DOMICILIO: form.direccion,
    TELEFONO: form.telefono,
    NACIMIENTO: form.nacimiento,
    LUGAR_NACIMIENTO: form.lugarNacimiento,
    OCUPACION: form.ocupacion,
    ESTADO_CIVIL: form.estadoCivil,
    EMPRESA: form.objeto,
    MONTO: `${form.moneda} ${form.monto}`.trim(),
    FECHA_LIMITE: form.fin,
    VIGENCIA: form.fin,
    CLAUSULAS_ADICIONALES: form.clausulas,
    FECHA_FIRMA: form.inicio,
  }), [form]);

  const borrador = useMemo(() => renderContratoCorretaje(campos), [campos]);

  async function descargarPdf(valores: Record<string, string>, nombre: string) {
    setDescargando(true);
    setMensaje(null);
    try {
      const res = await fetch("/api/contratos/pdf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campos: valores, nombre }),
      });
      if (!res.ok) throw new Error("No se pudo generar el PDF.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `contrato-${nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-") || "corretaje"}.pdf`;
      enlace.click();
      URL.revokeObjectURL(url);
      setMensaje("PDF descargado con el formato del contrato de corretaje.");
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo generar el PDF.");
    } finally {
      setDescargando(false);
    }
  }

  function descargar() {
    void descargarPdf(campos, form.contratante || "corretaje");
  }

  async function guardar() {
    setGuardando(true);
    setMensaje(null);
    try {
      const res = await fetch("/api/contratos", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: form.contratante ? `Contrato de ${form.contratante}` : "Contrato de corretaje",
          campos,
          contactId: contactoId,
        }),
      });
      if (!res.ok) throw new Error("No se pudo guardar el contrato.");
      setMensaje("Contrato guardado en el historial.");
      cargarGuardados();
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo guardar el contrato.");
    } finally {
      setGuardando(false);
    }
  }

  function cargar(contrato: ContratoGuardado) {
    const c = contrato.campos;
    setForm({
      ...VACIO,
      contratante: c.COMPRADOR ?? "",
      rfcContratante: c.RFC_COMPRADOR ?? "",
      telefono: c.TELEFONO ?? "",
      direccion: c.DOMICILIO ?? "",
      nacimiento: c.NACIMIENTO ?? "",
      lugarNacimiento: c.LUGAR_NACIMIENTO ?? "",
      ocupacion: c.OCUPACION ?? "",
      estadoCivil: c.ESTADO_CIVIL ?? "",
      contratista: c.CORREDORA ?? "",
      rfcContratista: c.RFC_CORREDORA ?? "",
      objeto: c.EMPRESA ?? "",
      monto: c.MONTO ?? "",
      fin: c.VIGENCIA ?? "",
      inicio: c.FECHA_FIRMA ?? "",
      clausulas: c.CLAUSULAS_ADICIONALES ?? "",
    });
    setMensaje(`Contrato "${contrato.title}" cargado.`);
  }

  async function eliminar(id: string) {
    const res = await fetch(`/api/contratos/${id}`, { method: "DELETE" });
    if (res.ok) cargarGuardados();
  }

  const filtrados = contactos.filter((contacto) =>
    !busqueda.trim() || `${contacto.name} ${contacto.phone ?? ""}`.toLowerCase().includes(busqueda.trim().toLowerCase())
  );

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-y-auto p-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">Contratos</h1>
          <p className="text-sm text-muted-foreground">Genera un borrador con los datos del cliente y ajusta las partes importantes.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" disabled={guardando} onClick={() => void guardar()}><Save className="mr-2 h-4 w-4" /> {guardando ? "Guardando…" : "Guardar contrato"}</Button>
          <Button disabled={descargando} onClick={() => void descargar()}><Download className="mr-2 h-4 w-4" /> {descargando ? "Generando PDF…" : "Descargar PDF"}</Button>
        </div>
      </header>

      {mensaje && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-2 text-sm text-success-text">{mensaje}</p>}

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm">Contratos guardados</CardTitle>
        </CardHeader>
        <CardContent>
          {guardados.length === 0 ? (
            <p className="text-xs text-muted-foreground">Todavía no hay contratos guardados.</p>
          ) : (
            <div className="space-y-1">
              {guardados.map((contrato) => (
                <div key={contrato.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-2 text-sm">
                  <FileSignature className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{contrato.title}</p>
                    <p className="text-xs text-muted-foreground">{new Date(contrato.createdAt).toLocaleString()} · {contrato.template}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => cargar(contrato)}>Cargar</Button>
                  <Button size="sm" variant="outline" disabled={descargando} onClick={() => void descargarPdf(contrato.campos, contrato.title)}><Download className="h-4 w-4" /> PDF</Button>
                  <Button size="sm" variant="destructive" onClick={() => void eliminar(contrato.id)}><Trash2 className="h-4 w-4" /></Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Datos del contrato</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">1 · Selecciona al cliente</p>
              <Input aria-label="Buscar cliente" placeholder="Buscar cliente…" value={busqueda} onChange={(event) => setBusqueda(event.target.value)} />
              <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border p-1">
                {filtrados.slice(0, 30).map((contacto) => (
                  <button key={contacto.id} type="button" onClick={() => elegirContacto(contacto)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
                    <UserRound className="h-4 w-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">{contacto.name}</span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">{contacto.phone ?? ""}</span>
                  </button>
                ))}
                {filtrados.length === 0 && <p className="p-2 text-xs text-muted-foreground">Sin clientes que coincidan.</p>}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">2 · Partes (se llenan solas, puedes editarlas)</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground">Contratante
                  <Input value={form.contratante} onChange={(event) => actualizar("contratante", event.target.value)} placeholder="Nombre del cliente" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">RFC del contratante
                  <Input value={form.rfcContratante} onChange={(event) => actualizar("rfcContratante", event.target.value)} placeholder="Si aparece en sus notas" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Teléfono
                  <Input value={form.telefono} onChange={(event) => actualizar("telefono", event.target.value)} placeholder="521..." />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Domicilio
                  <Input value={form.direccion} onChange={(event) => actualizar("direccion", event.target.value)} placeholder="Calle y número" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Fecha de nacimiento
                  <Input value={form.nacimiento} onChange={(event) => actualizar("nacimiento", event.target.value)} placeholder="28 de marzo de 1963" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Lugar de nacimiento
                  <Input value={form.lugarNacimiento} onChange={(event) => actualizar("lugarNacimiento", event.target.value)} placeholder="Tijuana, Baja California" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Ocupación
                  <Input value={form.ocupacion} onChange={(event) => actualizar("ocupacion", event.target.value)} placeholder="Empleada" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Estado civil
                  <Input value={form.estadoCivil} onChange={(event) => actualizar("estadoCivil", event.target.value)} placeholder="Soltera" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Contratista
                  <Input value={form.contratista} onChange={(event) => actualizar("contratista", event.target.value)} placeholder="Nombre del negocio" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">RFC del contratista
                  <Input value={form.rfcContratista} onChange={(event) => actualizar("rfcContratista", event.target.value)} placeholder="RFC de la empresa" />
                </label>
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">3 · Partes importantes del contrato</p>
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">Objeto
                  <Textarea rows={2} value={form.objeto} onChange={(event) => actualizar("objeto", event.target.value)} placeholder="Qué se contrata" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Monto
                  <Input value={form.monto} onChange={(event) => actualizar("monto", event.target.value)} placeholder="0.00" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Moneda
                  <Input value={form.moneda} onChange={(event) => actualizar("moneda", event.target.value)} placeholder="MXN" />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Inicio
                  <Input type="date" value={form.inicio} onChange={(event) => actualizar("inicio", event.target.value)} />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground">Fin
                  <Input type="date" value={form.fin} onChange={(event) => actualizar("fin", event.target.value)} />
                </label>
                <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">Cláusulas
                  <Textarea rows={4} value={form.clausulas} onChange={(event) => actualizar("clausulas", event.target.value)} placeholder="Condiciones y obligaciones de las partes" />
                </label>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm"><FileSignature className="h-4 w-4" /> Vista previa</CardTitle>
          </CardHeader>
          <CardContent>
            <pre className="min-h-[420px] whitespace-pre-wrap rounded-lg border bg-card p-4 font-sans text-sm leading-relaxed">{borrador}</pre>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
