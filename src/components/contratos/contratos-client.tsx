"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, FileSignature, Save, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { camposPendientes, camposPendientesColaboracion, renderContratoColaboracion, renderContratoCorretaje, SECCIONES_CONTRATO, type CampoContrato } from "@/server/contratos/plantilla-corretaje";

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
  domicilioCorredora: string;
  telefonosCorredora: string;
  objeto: string;
  inmueble: string;
  monto: string;
  moneda: string;
  enganche: string;
  saldo: string;
  fechaLimite: string;
  inicio: string;
  fin: string;
  ciudad: string;
  mesFirma: string;
  anioFirma: string;
  testigoUno: string;
  testigoDos: string;
  clausulas: string;
  participanteVictor: string;
  participanteEfrain: string;
  participanteAxel: string;
  nombreOperacion: string;
  giroOperacion: string;
  domicilioOperacion: string;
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
  domicilioCorredora: "",
  telefonosCorredora: "",
  objeto: "",
  inmueble: "",
  monto: "",
  moneda: "MXN",
  enganche: "",
  saldo: "",
  fechaLimite: "",
  inicio: "",
  fin: "",
  ciudad: "",
  mesFirma: "",
  anioFirma: "",
  testigoUno: "",
  testigoDos: "",
  clausulas: "",
  participanteVictor: "",
  participanteEfrain: "",
  participanteAxel: "",
  nombreOperacion: "",
  giroOperacion: "",
  domicilioOperacion: "",
};

const CLAVE_FORMULARIO: Record<string, keyof Formulario> = {
  COMPRADOR: "contratante",
  RFC_COMPRADOR: "rfcContratante",
  DOMICILIO: "direccion",
  TELEFONO: "telefono",
  NACIMIENTO: "nacimiento",
  LUGAR_NACIMIENTO: "lugarNacimiento",
  OCUPACION: "ocupacion",
  ESTADO_CIVIL: "estadoCivil",
  CORREDORA: "contratista",
  RFC_CORREDORA: "rfcContratista",
  DOMICILIO_CORREDORA: "domicilioCorredora",
  TELEFONOS_CORREDORA: "telefonosCorredora",
  EMPRESA: "objeto",
  INMUEBLE: "inmueble",
  MONTO: "monto",
  ENGANCHE: "enganche",
  SALDO: "saldo",
  FECHA_LIMITE: "fechaLimite",
  VIGENCIA: "fin",
  CIUDAD: "ciudad",
  FECHA_FIRMA: "inicio",
  MES_FIRMA: "mesFirma",
  ANIO_FIRMA: "anioFirma",
  TESTIGO_UNO: "testigoUno",
  TESTIGO_DOS: "testigoDos",
  CLAUSULAS_ADICIONALES: "clausulas",
  PARTICIPANTE_VICTOR: "participanteVictor",
  PARTICIPANTE_EFRAIN: "participanteEfrain",
  PARTICIPANTE_AXEL: "participanteAxel",
  NOMBRE_OPERACION: "nombreOperacion",
  GIRO_OPERACION: "giroOperacion",
  DOMICILIO_OPERACION: "domicilioOperacion",
};

const ESTADOS_CIVILES = ["Soltera", "Casada", "Divorciada", "Viuda", "Soltero", "Casado", "Divorciado", "Viudo"];

export function ContratosClient() {
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [form, setForm] = useState<Formulario>(VACIO);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [contactoId, setContactoId] = useState<string | null>(null);
  const [guardados, setGuardados] = useState<ContratoGuardado[]>([]);
  const [plantilla, setPlantilla] = useState<"corretaje" | "colaboracion">("corretaje");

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

  const campos = useMemo(() => {
    const valores: Record<string, string> = {};
    for (const [clave, campo] of Object.entries(CLAVE_FORMULARIO)) {
      const valor = form[campo]?.trim();
      if (valor) valores[clave] = valor;
    }
    if (form.monto.trim()) valores.MONTO = `${form.moneda} ${form.monto}`.trim();
    return valores;
  }, [form]);

  const borrador = useMemo(() => plantilla === "colaboracion" ? renderContratoColaboracion(campos) : renderContratoCorretaje(campos), [campos, plantilla]);
  const pendientes = useMemo(() => plantilla === "colaboracion" ? camposPendientesColaboracion(campos) : camposPendientes(campos), [campos, plantilla]);

  async function descargarPdf(valores: Record<string, string>, nombre: string, tipo: "corretaje" | "colaboracion" = plantilla) {
    setDescargando(true);
    setMensaje(null);
    try {
      const res = await fetch("/api/contratos/pdf", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campos: valores, nombre, template: tipo }),
      });
      if (!res.ok) throw new Error("No se pudo generar el PDF.");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `contrato-${nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, "-") || "corretaje"}.pdf`;
      enlace.click();
      URL.revokeObjectURL(url);
       setMensaje(`PDF descargado con el formato de ${tipo === "colaboracion" ? "convenio de colaboración" : "contrato de corretaje"}.`);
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
          template: plantilla,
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
    setPlantilla(contrato.template === "colaboracion" ? "colaboracion" : "corretaje");
    setForm((actual) => {
      const siguiente = { ...actual };
      for (const [clave, campo] of Object.entries(CLAVE_FORMULARIO)) {
        if (contrato.campos[clave] !== undefined) {
          (siguiente[campo] as string) = contrato.campos[clave] ?? "";
        }
      }
      return siguiente;
    });
    setMensaje(`Contrato "${contrato.title}" cargado.`);
  }

  async function eliminar(id: string) {
    const res = await fetch(`/api/contratos/${id}`, { method: "DELETE" });
    if (res.ok) cargarGuardados();
  }

  function campoContrato(campo: CampoContrato) {
    const clave = CLAVE_FORMULARIO[campo.clave];
    if (!clave) return null;
    const valor = (form[clave] as string) ?? "";
    const cambiar = (nuevo: string) => actualizar(clave, nuevo);
    return (
      <label key={campo.clave} className={`space-y-1 text-xs text-muted-foreground ${campo.tipo === "area" ? "sm:col-span-2" : ""}`}>
        {campo.etiqueta}
        {campo.clave === "ESTADO_CIVIL" ? (
          <select value={valor} onChange={(event) => cambiar(event.target.value)} className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm">
            <option value="">Sin capturar</option>
            {ESTADOS_CIVILES.map((estado) => <option key={estado} value={estado}>{estado}</option>)}
          </select>
        ) : campo.tipo === "area" ? (
          <Textarea rows={3} value={valor} onChange={(event) => cambiar(event.target.value)} />
        ) : (
          <Input type={campo.tipo === "fecha" ? "date" : "text"} value={valor} onChange={(event) => cambiar(event.target.value)} />
        )}
        <span className="block text-[10px] text-text-3">
          {campo.origen === "cliente" ? "Se llena con los datos del cliente" : campo.origen === "negocio" ? "Datos del negocio" : "Dato del contrato"}
        </span>
      </label>
    );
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
          <select aria-label="Tipo de documento" value={plantilla} onChange={(event) => setPlantilla(event.target.value as "corretaje" | "colaboracion")} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="corretaje">Contrato de corretaje</option>
            <option value="colaboracion">Convenio de colaboración</option>
          </select>
          <Button variant="outline" disabled={guardando} onClick={() => void guardar()}><Save className="mr-2 h-4 w-4" /> {guardando ? "Guardando…" : "Guardar contrato"}</Button>
          <Button disabled={descargando} onClick={() => void descargar()}><Download className="mr-2 h-4 w-4" /> {descargando ? "Generando PDF…" : "Descargar PDF"}</Button>
        </div>
      </header>

      {mensaje && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-2 text-sm text-success-text">{mensaje}</p>}

      <div role="status" className={`rounded-md border p-3 text-sm ${pendientes.length ? "border-warning-soft bg-warning-tint text-warning-text" : "border-success-soft bg-success-tint text-success-text"}`}>
        {pendientes.length
          ? `Faltan ${pendientes.length} campos por llenar: ${pendientes.map((campo) => campo.etiqueta).join(", ")}. El PDF los marca como [FALTA: ...].`
          : "Todos los campos del contrato están completos."}
      </div>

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
                   <Button size="sm" variant="outline" disabled={descargando} onClick={() => void descargarPdf(contrato.campos, contrato.title, contrato.template === "colaboracion" ? "colaboracion" : "corretaje")}><Download className="h-4 w-4" /> PDF</Button>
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
            {plantilla === "corretaje" && <div className="space-y-2">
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
            </div>}

            {plantilla === "colaboracion" ? (
              <section className="space-y-3 rounded-lg border p-3">
                <div><p className="text-xs font-semibold">1 · Participantes y operación</p><p className="text-[11px] text-muted-foreground">Estos datos aparecerán en el convenio formal y en la hoja de firmas.</p></div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {(["participanteVictor", "participanteEfrain", "participanteAxel", "nombreOperacion", "giroOperacion", "domicilioOperacion"] as const).map((campo) => (
                    <label key={campo} className="space-y-1 text-xs text-muted-foreground">{({ participanteVictor: "Participante 1", participanteEfrain: "Participante 2", participanteAxel: "Participante 3", nombreOperacion: "Nombre comercial", giroOperacion: "Giro de la operación", domicilioOperacion: "Domicilio de oficina" })[campo]}<Input value={form[campo]} onChange={(event) => actualizar(campo, event.target.value)} /></label>
                  ))}
                </div>
              </section>
            ) : null}

            <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">Moneda</p>
              <Input value={form.moneda} onChange={(event) => actualizar("moneda", event.target.value)} placeholder="MXN" />
            </div>

            {plantilla === "corretaje" && SECCIONES_CONTRATO.map((seccion, index) => (
              <section key={seccion.id} className="space-y-2 rounded-lg border p-3">
                <div>
                  <p className="text-xs font-semibold text-foreground">{index + 2} · {seccion.titulo}</p>
                  <p className="text-[11px] text-muted-foreground">{seccion.descripcion}</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {seccion.campos.map(campoContrato)}
                </div>
              </section>
            ))}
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
