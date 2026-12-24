"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Download, FileSignature, Save, Trash2, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { contractFieldsFromContact, type ContractContact } from "@/lib/contract-client-data";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { camposPendientes, camposPendientesColaboracion, renderContratoColaboracion, renderContratoCorretaje, SECCIONES_CONTRATO, type CampoContrato } from "@/server/contratos/plantilla-corretaje";

type Contacto = {
  id: string;
  name: string;
  phone: string | null;
};

type ContratoGuardado = {
  id: string;
  contactId: string | null;
  title: string;
  template: string;
  campos: Record<string, string>;
  createdAt: string;
};

type Empresa = {
  companyName?: string | null;
  legalRepresentativeName?: string | null;
  rfc?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
};

type PaperSize = "letter" | "oficio" | "a4";
type ExportFormat = "pdf" | "docx";
type PendingExport = { contactId: string | null; campos: Record<string, string>; nombre: string; tipo: "corretaje" | "colaboracion" };

const PAPER_CHOICES: { id: PaperSize; label: string; dimensions: string }[] = [
  { id: "letter", label: "Carta", dimensions: "21.59 × 27.94 cm" },
  { id: "oficio", label: "Oficio", dimensions: "21.59 × 34 cm" },
  { id: "a4", label: "A4", dimensions: "21 × 29.7 cm" },
];

type Formulario = {
  contratante: string;
  rfcContratante: string;
  representanteComprador: string;
  telefono: string;
  direccion: string;
  nacimiento: string;
  lugarNacimiento: string;
  ocupacion: string;
  estadoCivil: string;
  contratista: string;
  rfcContratista: string;
  representanteCorredora: string;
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
  estadoJurisdiccion: string;
  mesFirma: string;
  anioFirma: string;
  testigoUno: string;
  testigoDos: string;
  clausulas: string;
  anexos: string;
  participanteVictor: string;
  representanteVictor: string;
  participanteEfrain: string;
  representanteEfrain: string;
  participanteAxel: string;
  representanteAxel: string;
  porcentajeVictor: string;
  porcentajeEfrain: string;
  porcentajeAxel: string;
  nombreOperacion: string;
  giroOperacion: string;
  domicilioOperacion: string;
};

const CAMPOS_DOMICILIO: readonly (keyof Formulario)[] = ["direccion", "domicilioCorredora", "domicilioOperacion"];
const CAMPOS_IMPORTE: readonly (keyof Formulario)[] = ["monto", "enganche", "saldo"];
const CAMPOS_FIRMA: readonly (keyof Formulario)[] = [
  "contratante", "representanteComprador", "contratista", "representanteCorredora", "testigoUno", "testigoDos",
  "participanteVictor", "representanteVictor", "participanteEfrain", "representanteEfrain", "participanteAxel", "representanteAxel",
];

/** Máximo de caracteres según dónde cae el dato: firma, domicilio o párrafo. */
function limiteDe(campo: keyof Formulario): number {
  if (CAMPOS_FIRMA.includes(campo)) return PDF_TEXT_LIMITS.personName;
  if (CAMPOS_DOMICILIO.includes(campo)) return PDF_TEXT_LIMITS.contractAddress;
  return PDF_TEXT_LIMITS.contractText;
}

const VACIO: Formulario = {
  contratante: "",
  rfcContratante: "",
  representanteComprador: "",
  telefono: "",
  direccion: "",
  nacimiento: "",
  lugarNacimiento: "",
  ocupacion: "",
  estadoCivil: "",
  contratista: "",
  rfcContratista: "",
  representanteCorredora: "",
  domicilioCorredora: "",
  telefonosCorredora: "",
  objeto: "",
  inmueble: "",
  monto: "",
  moneda: "",
  enganche: "",
  saldo: "",
  fechaLimite: "",
  inicio: "",
  fin: "",
  ciudad: "",
  estadoJurisdiccion: "",
  mesFirma: "",
  anioFirma: "",
  testigoUno: "",
  testigoDos: "",
  clausulas: "",
  anexos: "",
  participanteVictor: "",
  representanteVictor: "",
  participanteEfrain: "",
  representanteEfrain: "",
  participanteAxel: "",
  representanteAxel: "",
  porcentajeVictor: "",
  porcentajeEfrain: "",
  porcentajeAxel: "",
  nombreOperacion: "",
  giroOperacion: "",
  domicilioOperacion: "",
};

const CLAVE_FORMULARIO: Record<string, keyof Formulario> = {
  COMPRADOR: "contratante",
  RFC_COMPRADOR: "rfcContratante",
  REPRESENTANTE_COMPRADOR: "representanteComprador",
  DOMICILIO: "direccion",
  TELEFONO: "telefono",
  NACIMIENTO: "nacimiento",
  LUGAR_NACIMIENTO: "lugarNacimiento",
  OCUPACION: "ocupacion",
  ESTADO_CIVIL: "estadoCivil",
  CORREDORA: "contratista",
  RFC_CORREDORA: "rfcContratista",
  REPRESENTANTE_CORREDORA: "representanteCorredora",
  DOMICILIO_CORREDORA: "domicilioCorredora",
  TELEFONOS_CORREDORA: "telefonosCorredora",
  EMPRESA: "objeto",
  INMUEBLE: "inmueble",
  MONTO: "monto",
  MONEDA: "moneda",
  ENGANCHE: "enganche",
  SALDO: "saldo",
  FECHA_LIMITE: "fechaLimite",
  VIGENCIA: "fin",
  CIUDAD: "ciudad",
  ESTADO_JURISDICCION: "estadoJurisdiccion",
  FECHA_FIRMA: "inicio",
  MES_FIRMA: "mesFirma",
  ANIO_FIRMA: "anioFirma",
  TESTIGO_UNO: "testigoUno",
  TESTIGO_DOS: "testigoDos",
  CLAUSULAS_ADICIONALES: "clausulas",
  ANEXOS: "anexos",
  PARTICIPANTE_VICTOR: "participanteVictor",
  REPRESENTANTE_VICTOR: "representanteVictor",
  PARTICIPANTE_EFRAIN: "participanteEfrain",
  REPRESENTANTE_EFRAIN: "representanteEfrain",
  PARTICIPANTE_AXEL: "participanteAxel",
  REPRESENTANTE_AXEL: "representanteAxel",
  PORCENTAJE_VICTOR: "porcentajeVictor",
  PORCENTAJE_EFRAIN: "porcentajeEfrain",
  PORCENTAJE_AXEL: "porcentajeAxel",
  NOMBRE_OPERACION: "nombreOperacion",
  GIRO_OPERACION: "giroOperacion",
  DOMICILIO_OPERACION: "domicilioOperacion",
};

const ESTADOS_CIVILES = ["Soltera", "Casada", "Divorciada", "Viuda", "Soltero", "Casado", "Divorciado", "Viudo"];

export function ContratosClient({ organizationId }: { organizationId: string }) {
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [busqueda, setBusqueda] = useState("");
  const [form, setForm] = useState<Formulario>(VACIO);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [contactoId, setContactoId] = useState<string | null>(null);
  const [contratoCargado, setContratoCargado] = useState(false);
  const [errorCliente, setErrorCliente] = useState<string | null>(null);
  const seleccion = useRef(0);
  const [guardados, setGuardados] = useState<ContratoGuardado[]>([]);
  const [plantilla, setPlantilla] = useState<"corretaje" | "colaboracion">("corretaje");
  const [formato, setFormato] = useState<ExportFormat>("pdf");
  const [paperSize, setPaperSize] = useState<PaperSize>("letter");
  const [paperModalOpen, setPaperModalOpen] = useState(false);
  const [pendingExport, setPendingExport] = useState<PendingExport | null>(null);

  const cargarGuardados = useCallback(() => {
    void fetch("/api/contratos").then((r) => r.ok ? r.json() : null).then((d: { contracts?: ContratoGuardado[] } | null) => setGuardados(d?.contracts ?? [])).catch(() => {});
  }, []);

  useEffect(() => {
    try {
      const savedPaper = window.localStorage.getItem(`contratos.paperSize:${organizationId}`);
      if (savedPaper === "letter" || savedPaper === "oficio" || savedPaper === "a4") setPaperSize(savedPaper);
    } catch { /* almacenamiento privado no disponible: se conserva Carta */ }
  }, [organizationId]);

  useEffect(() => {
    cargarGuardados();
    void fetch("/api/contacts").then((r) => r.ok ? r.json() : null).then((d: { contacts?: Contacto[] } | null) => setContactos(d?.contacts ?? [])).catch(() => {});
    void fetch("/api/settings/business").then((r) => r.ok ? r.json() : null).then((d: { settings?: Empresa } | null) => {
      const empresa = d?.settings;
      if (!empresa) return;
      setForm((actual) => ({
        ...actual,
        contratista: empresa.companyName ?? actual.contratista,
        representanteCorredora: empresa.legalRepresentativeName ?? actual.representanteCorredora,
        rfcContratista: empresa.rfc ?? actual.rfcContratista,
        domicilioCorredora: empresa.address ?? actual.domicilioCorredora,
        telefonosCorredora: empresa.phone ?? actual.telefonosCorredora,
      }));
    }).catch(() => {});
  }, [cargarGuardados]);

  function actualizar(campo: keyof Formulario, valor: string) {
    setForm((actual) => ({ ...actual, [campo]: valor }));
  }

  /** Pide la ficha al momento: la lista pudo cargarse antes de editar al cliente. */
  async function elegirContacto(id: string) {
    const turno = ++seleccion.current;
    setMensaje(null);
    setErrorCliente(null);
    const contacto = await fetch(`/api/contacts/${id}`)
      .then((r) => r.ok ? r.json() as Promise<{ contact: ContractContact }> : null)
      .then((d) => d?.contact ?? null)
      .catch(() => null);
    if (turno !== seleccion.current) return;
    if (!contacto) {
      setErrorCliente("No se pudieron cargar los datos del cliente. El contrato no cambió; inténtalo de nuevo.");
      return;
    }
    const datos = contractFieldsFromContact(contacto);
    // Al cambiar de cliente no queda nada del anterior. Lo ya escrito solo se
    // conserva si es el mismo cliente o si el contrato estaba en blanco.
    const conservar = contactoId === id || (contactoId === null && !contratoCargado);
    setForm((actual) => {
      const siguiente = { ...actual };
      for (const [clave, valor] of Object.entries(datos)) {
        const campo = CLAVE_FORMULARIO[clave];
        if (campo && (valor || !conservar)) siguiente[campo] = valor;
      }
      return siguiente;
    });
    setContactoId(id);
    setContratoCargado(false);
    setMensaje(`Datos de ${contacto.name} cargados en el contrato.`);
  }

  const campos = useMemo(() => {
    const valores: Record<string, string> = {};
    for (const [clave, campo] of Object.entries(CLAVE_FORMULARIO)) {
      const valor = form[campo]?.trim();
      if (valor) valores[clave] = valor;
    }
    if (form.monto.trim()) valores.MONTO = form.monto.trim();
    return valores;
  }, [form]);

  const borrador = useMemo(() => plantilla === "colaboracion" ? renderContratoColaboracion(campos) : renderContratoCorretaje(campos), [campos, plantilla]);
  const pendientes = useMemo(() => plantilla === "colaboracion" ? camposPendientesColaboracion(campos) : camposPendientes(campos), [campos, plantilla]);

  async function descargarArchivo(
    output: ExportFormat,
    valores: Record<string, string>,
    nombre: string,
    tipo: "corretaje" | "colaboracion",
    contactId: string | null,
    paper: PaperSize = "letter"
  ) {
    setDescargando(true);
    setMensaje(null);
    try {
      const res = await fetch(output === "pdf" ? "/api/contratos/pdf" : "/api/contratos/docx", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ campos: valores, nombre, template: tipo, contactId, ...(output === "pdf" ? { paperSize: paper } : {}) }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(data?.error?.message ?? `No se pudo generar el archivo ${output === "pdf" ? "PDF" : "Word"}.`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const enlace = document.createElement("a");
      enlace.href = url;
      enlace.download = `contrato-${nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "corretaje"}.${output}`;
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setMensaje(`${output === "pdf" ? "PDF" : "Word"} generado${output === "pdf" ? ` en papel ${PAPER_CHOICES.find((item) => item.id === paper)?.label ?? "Carta"}` : " en tamaño Carta"}.`);
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo generar el documento.");
    } finally {
      setDescargando(false);
    }
  }

  function solicitarDescarga(valores: Record<string, string>, nombre: string, tipo: "corretaje" | "colaboracion" = plantilla, output: ExportFormat = formato, contactId: string | null = contactoId) {
    const pending = { contactId, campos: valores, nombre, tipo };
    if (output === "pdf") {
      setPendingExport(pending);
      setPaperModalOpen(true);
      return;
    }
    void descargarArchivo("docx", valores, nombre, tipo, contactId, "letter");
  }

  function generarPdf() {
    if (!pendingExport) return;
    try { window.localStorage.setItem(`contratos.paperSize:${organizationId}`, paperSize); } catch { /* preferencia solo de esta sesión */ }
    const pending = pendingExport;
    setPaperModalOpen(false);
    setPendingExport(null);
    void descargarArchivo("pdf", pending.campos, pending.nombre, pending.tipo, pending.contactId, paperSize);
  }

  function descargar() {
    solicitarDescarga(campos, form.contratante || (plantilla === "colaboracion" ? "convenio-colaboracion" : "corretaje"));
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
    seleccion.current += 1;
    setErrorCliente(null);
    setContactoId(contrato.contactId);
    setContratoCargado(true);
    setPlantilla(contrato.template === "colaboracion" ? "colaboracion" : "corretaje");
    setForm((actual) => {
      // Solo se conservan los datos del negocio: lo demás es del contrato que se abre.
      const siguiente: Formulario = {
        ...VACIO,
        contratista: actual.contratista,
        rfcContratista: actual.rfcContratista,
        representanteCorredora: actual.representanteCorredora,
        domicilioCorredora: actual.domicilioCorredora,
        telefonosCorredora: actual.telefonosCorredora,
      };
      for (const [clave, campo] of Object.entries(CLAVE_FORMULARIO)) {
        if (contrato.campos[clave] !== undefined) {
          let stored = contrato.campos[clave] ?? "";
          if (clave === "MONTO") {
            const legacyCurrency = stored.match(/^([A-Z]{3})\s+/i)?.[1];
            if (legacyCurrency) siguiente.moneda = legacyCurrency.toUpperCase();
            stored = stored.replace(/^[A-Z]{3}\s+/i, "");
          }
          (siguiente[campo] as string) = stored;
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
          <LimitedTextarea limit={PDF_TEXT_LIMITS.contractLongText} rows={3} value={valor} onChange={(event) => cambiar(event.target.value)} />
        ) : campo.tipo === "fecha"
            ? <Input type="date" value={valor} onChange={(event) => cambiar(event.target.value)} />
            : CAMPOS_IMPORTE.includes(clave)
              ? <NumberInput allowText min={0} maxLength={limiteDe(clave)} value={valor} onValueChange={cambiar} />
              : <LimitedInput limit={limiteDe(clave)} value={valor} onChange={(event) => cambiar(event.target.value)} />}
        <span className="block text-[10px] text-text-3">
          {campo.origen === "negocio" ? "Datos del negocio" : "Se llena con los datos del cliente"}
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
        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <select aria-label="Tipo de documento" value={plantilla} onChange={(event) => setPlantilla(event.target.value as "corretaje" | "colaboracion")} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="corretaje">Contrato de corretaje</option>
            <option value="colaboracion">Convenio de colaboración</option>
          </select>
          <select aria-label="Formato de salida" value={formato} onChange={(event) => setFormato(event.target.value as ExportFormat)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="pdf">PDF</option>
            <option value="docx">Word (.docx)</option>
          </select>
          <Button variant="outline" disabled={guardando} onClick={() => void guardar()}><Save className="mr-2 h-4 w-4" /> {guardando ? "Guardando…" : "Guardar contrato"}</Button>
          <Button disabled={descargando} onClick={() => void descargar()}><Download className="mr-2 h-4 w-4" /> {descargando ? "Generando…" : formato === "pdf" ? "Descargar PDF" : "Descargar Word"}</Button>
        </div>
      </header>

      {errorCliente && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-2 text-sm text-danger-text">{errorCliente}</p>}
      {mensaje && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-2 text-sm text-success-text">{mensaje}</p>}

      <div role="status" className={`rounded-md border p-3 text-sm ${pendientes.length ? "border-warning-soft bg-warning-tint text-warning-text" : "border-success-soft bg-success-tint text-success-text"}`}>
        {pendientes.length
          ? `Faltan ${pendientes.length} campos por llenar: ${pendientes.map((campo) => campo.etiqueta).join(", ")}. El documento los marcará como [PENDIENTE: campo].`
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
                   <Button size="sm" variant="outline" disabled={descargando} onClick={() => solicitarDescarga(contrato.campos, contrato.title, contrato.template === "colaboracion" ? "colaboracion" : "corretaje", "pdf", contrato.contactId)}><Download className="h-4 w-4" /> PDF</Button>
                   <Button size="sm" variant="outline" disabled={descargando} onClick={() => solicitarDescarga(contrato.campos, contrato.title, contrato.template === "colaboracion" ? "colaboracion" : "corretaje", "docx", contrato.contactId)}><Download className="h-4 w-4" /> Word</Button>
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
                  <button key={contacto.id} type="button" onClick={() => void elegirContacto(contacto.id)} className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-accent">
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
                  {(["participanteVictor", "representanteVictor", "porcentajeVictor", "participanteEfrain", "representanteEfrain", "porcentajeEfrain", "participanteAxel", "representanteAxel", "porcentajeAxel", "nombreOperacion", "giroOperacion", "domicilioOperacion"] as const).map((campo) => (
                    <label key={campo} className="space-y-1 text-xs text-muted-foreground">{({ participanteVictor: "Participante 1", representanteVictor: "Representante participante 1 (si aplica)", porcentajeVictor: "Participación participante 1 (%)", participanteEfrain: "Participante 2", representanteEfrain: "Representante participante 2 (si aplica)", porcentajeEfrain: "Participación participante 2 (%)", participanteAxel: "Participante 3", representanteAxel: "Representante participante 3 (si aplica)", porcentajeAxel: "Participación participante 3 (%)", nombreOperacion: "Nombre comercial", giroOperacion: "Giro de la operación", domicilioOperacion: "Domicilio de oficina" })[campo]}{campo.startsWith("porcentaje")
                      ? <Input type="number" min={0} max={100} step="0.01" value={form[campo]} onChange={(event) => actualizar(campo, event.target.value)} />
                      : <LimitedInput limit={limiteDe(campo)} value={form[campo]} onChange={(event) => actualizar(campo, event.target.value)} />}</label>
                  ))}
                  <label className="space-y-1 text-xs text-muted-foreground">Ciudad de firma<LimitedInput limit={limiteDe("ciudad")} value={form.ciudad} onChange={(event) => actualizar("ciudad", event.target.value)} /></label>
                  <label className="space-y-1 text-xs text-muted-foreground">Estado de jurisdicción<LimitedInput limit={limiteDe("estadoJurisdiccion")} value={form.estadoJurisdiccion} onChange={(event) => actualizar("estadoJurisdiccion", event.target.value)} /></label>
                  <label className="space-y-1 text-xs text-muted-foreground">Fecha de firma<Input type="date" value={form.inicio} onChange={(event) => actualizar("inicio", event.target.value)} /></label>
                  <label className="space-y-1 text-xs text-muted-foreground">Testigo 1 (opcional)<LimitedInput limit={limiteDe("testigoUno")} value={form.testigoUno} onChange={(event) => actualizar("testigoUno", event.target.value)} /></label>
                  <label className="space-y-1 text-xs text-muted-foreground">Testigo 2 (opcional)<LimitedInput limit={limiteDe("testigoDos")} value={form.testigoDos} onChange={(event) => actualizar("testigoDos", event.target.value)} /></label>
                  <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">Cláusulas adicionales (opcional)<LimitedTextarea limit={PDF_TEXT_LIMITS.contractLongText} rows={3} value={form.clausulas} onChange={(event) => actualizar("clausulas", event.target.value)} /></label>
                  <label className="space-y-1 text-xs text-muted-foreground sm:col-span-2">Anexos (opcional)<LimitedTextarea limit={PDF_TEXT_LIMITS.contractLongText} rows={3} value={form.anexos} onChange={(event) => actualizar("anexos", event.target.value)} placeholder="Título del anexo en la primera línea; contenido debajo. Separa anexos con una línea en blanco." /><span className="block text-[10px] text-text-3">Cada anexo se exporta en una página nueva.</span></label>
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

      {paperModalOpen && (
        <div className="fixed inset-0 z-[80] grid place-items-center bg-overlay p-4" onClick={() => { setPaperModalOpen(false); setPendingExport(null); }}>
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="contract-paper-title"
            className="w-full max-w-md rounded-xl border bg-card p-5 shadow-pop"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="contract-paper-title" className="text-lg font-semibold">Tipo de papel para impresión</h2>
            <p className="mt-1 text-sm text-muted-foreground">El tamaño elegido se aplica al archivo PDF y se recordará para la próxima exportación.</p>
            <fieldset className="mt-4 space-y-2">
              <legend className="sr-only">Selecciona tamaño de papel</legend>
              {PAPER_CHOICES.map((paper) => (
                <label key={paper.id} className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 ${paperSize === paper.id ? "border-brand-text bg-brand-tint" : "border-border hover:bg-accent"}`}>
                  <input type="radio" name="contract-paper-size" value={paper.id} checked={paperSize === paper.id} onChange={() => {
                    setPaperSize(paper.id);
                    try { window.localStorage.setItem(`contratos.paperSize:${organizationId}`, paper.id); } catch { /* preferencia disponible en el estado de la sesión */ }
                  }} />
                  <span className="flex-1"><span className="block text-sm font-medium">{paper.label}</span><span className="block text-xs text-muted-foreground">{paper.dimensions}</span></span>
                </label>
              ))}
            </fieldset>
            <footer className="mt-5 flex justify-end gap-2">
              <Button variant="outline" onClick={() => { setPaperModalOpen(false); setPendingExport(null); }}>Cancelar</Button>
              <Button disabled={!pendingExport || descargando} onClick={generarPdf}>{descargando ? "Generando…" : "Generar PDF"}</Button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
