"use client";

import { ModuleSearch } from "@/components/module-search";
import { PhoneList, PhoneRow, Pill } from "@/components/phone-list";
import { useIsPhone } from "@/components/use-is-phone";
import { matchesAllTerms } from "@/lib/search";
import { AddButton } from "@/components/ui/add-button";
import { parseMoneyToCents, formatMoneyCents } from "@/lib/money";
import { PageHeader } from "@/components/page-header";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Download, FileSignature, MoreHorizontal, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ContactPicker, PEOPLE_KINDS } from "@/components/contact-picker";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { contractFieldsFromContact, type ContractContact } from "@/lib/contract-client-data";
import { WordTemplatesCard } from "@/components/contratos/word-templates-card";
import { fillText, WORD_TEMPLATE_ID, type WordTemplate } from "@/lib/contract-word";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { camposPendientes, camposPendientesColaboracion, renderContratoColaboracion, renderContratoCorretaje, SECCIONES_CONTRATO, type CampoContrato } from "@/server/contratos/plantilla-corretaje";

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

/** Las dos del sistema, o el id de un contrato propio en Word. */
type Plantilla = string;
const NOMBRE_PLANTILLA: Record<string, string> = { corretaje: "Corretaje", colaboracion: "Colaboración" };
/** Datos que a un contrato guardado le faltan por llenar. */
const faltantes = (contrato: ContratoGuardado, propias: WordTemplate[]) =>
  WORD_TEMPLATE_ID.test(contrato.template)
    ? (propias.find((item) => item.id === contrato.template)?.fields ?? []).filter((field) => !contrato.campos[field.key]).length
    : (contrato.template === "colaboracion" ? camposPendientesColaboracion : camposPendientes)(contrato.campos).length;
const nombreDePlantilla = (id: string, propias: WordTemplate[]) =>
  WORD_TEMPLATE_ID.test(id) ? propias.find((item) => item.id === id)?.name ?? "Plantilla eliminada" : id;

type PaperSize = "letter" | "oficio" | "a4";
type ExportFormat = "pdf" | "docx";
type PendingExport = { contactId: string | null; campos: Record<string, string>; nombre: string; tipo: Plantilla };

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

export function ContratosClient({ organizationId, canManageTemplates }: { organizationId: string; canManageTemplates: boolean }) {
  const phone = useIsPhone();
  /** En el teléfono: la lista de guardados, o el contrato que se está llenando. */
  const [editando, setEditando] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [abierto, setAbierto] = useState<string | null>(null);
  const [form, setForm] = useState<Formulario>(VACIO);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [descargando, setDescargando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [contactoId, setContactoId] = useState<string | null>(null);
  const [contratoCargado, setContratoCargado] = useState(false);
  const [errorCliente, setErrorCliente] = useState<string | null>(null);
  const seleccion = useRef(0);
  const [guardados, setGuardados] = useState<ContratoGuardado[]>([]);
  const [plantilla, setPlantilla] = useState<Plantilla>("corretaje");
  const [propias, setPropias] = useState<WordTemplate[]>([]);
  /** Datos que solo existen en un contrato propio, por su clave. */
  const [extras, setExtras] = useState<Record<string, string>>({});
  const word = propias.find((item) => item.id === plantilla) ?? null;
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
    void fetch("/api/contratos/plantillas").then((r) => r.ok ? r.json() : null).then((d: { templates?: WordTemplate[] } | null) => setPropias(d?.templates ?? [])).catch(() => {});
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
    if (!word) return valores;
    // Un contrato propio solo lleva los datos que su documento pide.
    return Object.fromEntries(word.fields.flatMap((field) => {
      const valor = field.source === "propio" ? extras[field.key]?.trim() : valores[field.key];
      return valor ? [[field.key, valor]] : [];
    }));
  }, [form, word, extras]);

  const borrador = useMemo(() => word ? fillText(word.text, campos) : plantilla === "colaboracion" ? renderContratoColaboracion(campos) : renderContratoCorretaje(campos), [campos, plantilla, word]);
  const pendientes = useMemo(() => word
    ? word.fields.filter((field) => !campos[field.key]).map((field) => ({ clave: field.key, etiqueta: field.label }))
    : plantilla === "colaboracion" ? camposPendientesColaboracion(campos) : camposPendientes(campos), [campos, plantilla, word]);

  async function descargarArchivo(
    output: ExportFormat,
    valores: Record<string, string>,
    nombre: string,
    tipo: Plantilla,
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
      setMensaje(`${output === "pdf" ? "PDF" : "Word"} generado${output === "pdf" ? ` en papel ${PAPER_CHOICES.find((item) => item.id === paper)?.label ?? "Carta"}` : WORD_TEMPLATE_ID.test(tipo) ? " con el formato de tu documento" : " en tamaño Carta"}.`);
    } catch (error) {
      setMensaje(error instanceof Error ? error.message : "No se pudo generar el documento.");
    } finally {
      setDescargando(false);
    }
  }

  function solicitarDescarga(valores: Record<string, string>, nombre: string, tipo: Plantilla = plantilla, output: ExportFormat = word ? "docx" : formato, contactId: string | null = contactoId) {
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
          title: [word?.name ?? "Contrato", form.contratante && `de ${form.contratante}`].filter(Boolean).join(" ").slice(0, 255),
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

  /** En blanco, salvo los datos del negocio. */
  function nuevo() {
    seleccion.current += 1;
    setErrorCliente(null);
    setMensaje(null);
    setContactoId(null);
    setContratoCargado(false);
    setExtras({});
    setForm((actual) => ({
      ...VACIO,
      contratista: actual.contratista,
      rfcContratista: actual.rfcContratista,
      representanteCorredora: actual.representanteCorredora,
      domicilioCorredora: actual.domicilioCorredora,
      telefonosCorredora: actual.telefonosCorredora,
    }));
    setEditando(true);
  }

  function cargar(contrato: ContratoGuardado) {
    setEditando(true);
    seleccion.current += 1;
    setErrorCliente(null);
    setContactoId(contrato.contactId);
    setContratoCargado(true);
    setPlantilla(contrato.template);
    setExtras(Object.fromEntries(Object.entries(contrato.campos).filter(([clave]) => !CLAVE_FORMULARIO[clave])));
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

  const guardadosVisibles = guardados.filter((contrato) => matchesAllTerms(busqueda, { text: [contrato.title, contrato.campos.COMPRADOR, contrato.campos.INMUEBLE, NOMBRE_PLANTILLA[contrato.template] ?? nombreDePlantilla(contrato.template, propias)] }));
  const plantillasWord = (
      <WordTemplatesCard
        templates={propias}
        canManage={canManageTemplates}
        active={plantilla}
        collapsed={Boolean(phone)}
        onUse={(id) => { setPlantilla(id); if (phone && !editando) nuevo(); }}
        onChange={(lista) => {
          setPropias(lista);
          if (WORD_TEMPLATE_ID.test(plantilla) && !lista.some((item) => item.id === plantilla)) setPlantilla("corretaje");
        }}
      />
  );
  const lista = Boolean(phone) && !editando;
  const papel = paperModalOpen && (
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
  );

  if (lista) return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader module="Comercial · Contratos" title="Contratos" actions={<AddButton onClick={nuevo}>Agregar contrato</AddButton>}>
        <ModuleSearch className="mt-3" value={busqueda} onChange={setBusqueda} placeholder="Buscar cliente o tipo…" />
      </PageHeader>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        {mensaje && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-2 text-sm text-success-text">{mensaje}</p>}
        {guardadosVisibles.length === 0 ? (
          <p className="rounded-2xl border bg-card p-4 text-sm text-text-2">{busqueda.trim() ? `Ningún contrato coincide con «${busqueda.trim()}».` : "Todavía no hay contratos guardados. Toca «Agregar» para llenar el primero."}</p>
        ) : (
          <PhoneList data-contract-list="">
            {guardadosVisibles.map((contrato) => {
              const faltan = faltantes(contrato, propias);
              const monto = parseMoneyToCents((contrato.campos.MONTO ?? "").replace(/^[A-Z]{3}\s+/i, ""));
              return (
                <PhoneRow
                  key={contrato.id}
                  icon={FileSignature}
                  label={`Abrir ${contrato.title}`}
                  title={contrato.campos.COMPRADOR || contrato.title}
                  fields={[
                    { label: "Tipo", value: NOMBRE_PLANTILLA[contrato.template] ?? nombreDePlantilla(contrato.template, propias) },
                    contrato.campos.INMUEBLE && { label: "Inmueble", value: contrato.campos.INMUEBLE },
                    { label: "Creado", value: new Date(contrato.createdAt).toLocaleDateString("es-MX", { day: "numeric", month: "short", year: "numeric" }) },
                  ]}
                  pills={faltan > 0 ? <Pill tone="warning">{faltan === 1 ? "Falta 1 dato" : `Faltan ${faltan} datos`}</Pill> : <Pill tone="success">Completo</Pill>}
                  value={monto ? formatMoneyCents(monto, "MXN") : undefined}
                  onOpen={() => cargar(contrato)}
                  action={<Button size="icon" variant="ghost" className="h-11 w-11" aria-label={`Opciones de ${contrato.title}`} aria-expanded={abierto === contrato.id} onClick={() => setAbierto(abierto === contrato.id ? null : contrato.id)}><MoreHorizontal className="h-5 w-5 text-text-2" /></Button>}
                >
                  {abierto === contrato.id && (
                    <div className="flex flex-wrap gap-2 border-t px-3.5 py-2.5">
                      {!WORD_TEMPLATE_ID.test(contrato.template) && <Button className="h-11" variant="outline" disabled={descargando} onClick={() => solicitarDescarga(contrato.campos, contrato.title, contrato.template, "pdf", contrato.contactId)}><Download className="h-4 w-4" />PDF</Button>}
                      <Button className="h-11" variant="outline" disabled={descargando} onClick={() => solicitarDescarga(contrato.campos, contrato.title, contrato.template, "docx", contrato.contactId)}><Download className="h-4 w-4" />Word</Button>
                      <Button className="h-11 border-danger-soft text-danger-text" variant="outline" aria-label={`Eliminar ${contrato.title}`} onClick={() => void eliminar(contrato.id)}><Trash2 className="h-4 w-4" />Eliminar</Button>
                    </div>
                  )}
                </PhoneRow>
              );
            })}
          </PhoneList>
        )}
        {plantillasWord}
      </div>
      {papel}
    </div>
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        phoneExtras={false}
        module="Comercial · Contratos"
        title="Contratos"
        description="Genera un borrador con los datos del cliente y ajusta las partes importantes."
        actions={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap sm:items-center">
          <select aria-label="Tipo de documento" value={plantilla} onChange={(event) => setPlantilla(event.target.value)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="corretaje">Contrato de corretaje</option>
            <option value="colaboracion">Convenio de colaboración</option>
            {propias.length > 0 && <optgroup label="Mis contratos en Word">{propias.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</optgroup>}
          </select>
          <select aria-label="Formato de salida" disabled={word !== null} value={word ? "docx" : formato} onChange={(event) => setFormato(event.target.value as ExportFormat)} className="h-9 rounded-md border bg-background px-2 text-sm">
            <option value="pdf">PDF</option>
            <option value="docx">Word (.docx)</option>
          </select>
          <Button variant="outline" disabled={guardando} onClick={() => void guardar()}><Save className="mr-2 h-4 w-4" /> {guardando ? "Guardando…" : "Guardar contrato"}</Button>
          <Button disabled={descargando} onClick={() => void descargar()}><Download className="mr-2 h-4 w-4" /> {descargando ? "Generando…" : formato === "pdf" && !word ? "Descargar PDF" : "Descargar Word"}</Button>
        </div>
        }
      />
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 sm:p-6">

      {phone && <Button variant="ghost" className="-mb-2 -ml-2 h-11 self-start px-2" onClick={() => setEditando(false)}><ArrowLeft className="h-4 w-4" />Contratos guardados</Button>}
      {errorCliente && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-2 text-sm text-danger-text">{errorCliente}</p>}
      {mensaje && <p role="status" className="rounded-md border border-success-soft bg-success-tint p-2 text-sm text-success-text">{mensaje}</p>}

      <div className={`rounded-lg border p-3 text-sm ${pendientes.length ? "border-warning-soft bg-warning-tint text-warning-text" : "border-success-soft bg-success-tint text-success-text"}`}>
        <p role="status" className="font-medium">
          {pendientes.length
            ? `${pendientes.length === 1 ? "Falta 1 campo" : `Faltan ${pendientes.length} campos`} por llenar`
            : "Todos los campos del contrato están completos."}
        </p>
        {pendientes.length > 0 && (
          <details className="mt-1 text-[13px]">
            <summary className="w-fit cursor-pointer rounded underline-offset-4 hover:underline">Ver cuáles faltan</summary>
            <ul className="mt-2 flex flex-wrap gap-1.5">
              {pendientes.map((campo) => (
                <li key={campo.etiqueta} className="rounded-full border border-warning-soft bg-card px-2 py-0.5 text-xs text-foreground">{campo.etiqueta}</li>
              ))}
            </ul>
            <p className="mt-2">Puedes descargar así: el documento los marca como [PENDIENTE: campo].</p>
          </details>
        )}
      </div>

      {!phone && plantillasWord}

      <Card className="max-md:hidden">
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
                    <p className="text-xs text-muted-foreground">{new Date(contrato.createdAt).toLocaleString()} · {nombreDePlantilla(contrato.template, propias)}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => cargar(contrato)}>Cargar</Button>
                  {!WORD_TEMPLATE_ID.test(contrato.template) && <Button size="sm" variant="outline" disabled={descargando} onClick={() => solicitarDescarga(contrato.campos, contrato.title, contrato.template, "pdf", contrato.contactId)}><Download className="h-4 w-4" /> PDF</Button>}
                   <Button size="sm" variant="outline" disabled={descargando} onClick={() => solicitarDescarga(contrato.campos, contrato.title, contrato.template, "docx", contrato.contactId)}><Download className="h-4 w-4" /> Word</Button>
                  <Button size="sm" variant="ghost" aria-label={`Eliminar ${contrato.title}`} title="Eliminar contrato" className="text-danger-text" onClick={() => void eliminar(contrato.id)}><Trash2 className="h-4 w-4" /></Button>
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
            {plantilla !== "colaboracion" && <div className="space-y-2">
              <p className="text-xs font-semibold text-muted-foreground">1 · Selecciona al cliente</p>
              <ContactPicker label="Cliente" kinds={PEOPLE_KINDS} defaultKind="cliente" value={contactoId} onChange={(id) => { if (id) void elegirContacto(id); else setContactoId(null); }} />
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

            {word && (
              <section className="space-y-2 rounded-lg border p-3" data-word-fields>
                <p className="text-sm font-semibold">2 · Datos que pide «{word.name}»</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {word.fields.map((field) => field.source === "propio" ? (
                    <label key={field.key} className="space-y-1 text-xs text-muted-foreground">
                      {field.label}
                      <LimitedInput limit={PDF_TEXT_LIMITS.contractText} value={extras[field.key] ?? ""} onChange={(event) => setExtras((actual) => ({ ...actual, [field.key]: event.target.value }))} />
                    </label>
                  ) : campoContrato({ clave: field.key, etiqueta: field.label, origen: field.source, tipo: field.type }))}
                </div>
              </section>
            )}

            {!word && <label className="block space-y-2">
              <span className="block text-xs font-semibold text-muted-foreground">Moneda</span>
              <Input value={form.moneda} onChange={(event) => actualizar("moneda", event.target.value)} placeholder="MXN" />
            </label>}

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

      {papel}
    </div>
  );
}
