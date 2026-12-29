"use client";

import { useRemembered } from "@/lib/remembered";
import { Loading } from "@/components/ui/loading";
import { useTapAway } from "@/lib/use-tap-away";
import { EmptyState } from "@/components/ui/empty-state";
import { ModuleSearch } from "@/components/module-search";
import { PhoneList, PhoneRow, Pill } from "@/components/phone-list";
import { useIsPhone } from "@/components/use-is-phone";
import { PageHeader } from "@/components/page-header";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Beaker, Copy, Eye, Factory, Pencil, Plus, Trash2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { Textarea } from "@/components/ui/textarea";
import { confirmAction } from "@/components/ui/confirm";
import { DataFields, type DataField } from "@/components/ui/data-fields";

type Material = {
  id: string;
  name: string;
  unit: string;
  unitPriceCents: number | null;
  minimumQuantity: number | null;
  currentQuantity: number | null;
  active: boolean;
  updatedAt: string;
};
type InstructionLine = {
  id: string;
  materialId: string | null;
  sourceCostLineId: string | null;
  name: string;
  quantity: string | null;
  unit: string;
  unitPriceCents: number | null;
  wastePercent: string | null;
};
type Instruction = {
  id: string;
  productId: string | null;
  productName: string | null;
  name: string;
  active: boolean;
  versionId: string;
  version: number;
  instructionsText: string;
  lines: InstructionLine[];
  sourceRecipeHash: string | null;
  sourceChanged: boolean;
  updatedAt: string;
};
type ProductOption = { id: string; name: string; recipeLines: number };
type Production = {
  id: string;
  instructionId: string;
  instructionName: string;
  productId: string | null;
  productName: string;
  pieces: number;
  costCents: number;
  wasteCostCents: number;
  createdAt: string;
  archivedAt: string | null;
};
type ProjectedLine = Omit<InstructionLine, "name" | "unit"> & {
  nombre: string;
  unidad: string;
  necesarioEstandar: number | null;
  usadoConMerma: number | null;
  existenciaAntes: number | null;
  existenciaRestante: number | null;
  porcentajeRestante: number | null;
  piezasAdicionales: number | null;
  costoElaboracionCentavos: number | null;
  costoMermaCentavos: number | null;
  estado: "ok" | "bajo_minimo" | "insuficiente" | "sin_existencia";
};
type Projection = {
  piezas: number | null;
  lineas: ProjectedLine[];
  incompletos: string[];
  costoElaboracionCentavos: number | null;
  costoMermaCentavos: number | null;
  insumoLimitante: { id: string; nombre: string; piezas: number } | null;
};
type LineDraft = {
  id?: string;
  materialId: string;
  quantity: string;
  wastePercent: string;
};

function numberText(value: number | null | undefined, digits = 4): string {
  return value == null || !Number.isFinite(value)
    ? "—"
    : new Intl.NumberFormat("es-MX", { maximumFractionDigits: digits }).format(value);
}

function lastUpdated(iso: string | undefined): string {
  if (!iso) return "Sin registro de cambios";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "Sin registro de cambios";
  return `Actualizado: ${date.toLocaleString("es-MX", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`;
}

function money(cents: number | null | undefined): string {
  return cents == null || !Number.isFinite(cents)
    ? "—"
    : new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" }).format(cents / 100);
}

function decimal(value: string): number | null {
  if (!value.trim()) return null;
  const parsed = Number(value.trim().replace(",", "."));
  return Number.isFinite(parsed) ? parsed : null;
}

type Usage = { name: string; pieces: number | null };
const isLow = (material: Material) =>
  material.currentQuantity !== null && material.minimumQuantity !== null && material.currentQuantity < material.minimumQuantity;
const valueOf = (material: Material) =>
  material.currentQuantity === null || material.unitPriceCents === null ? null : Math.round(material.currentQuantity * material.unitPriceCents);

async function responseData<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null) as (T & { error?: { message?: string } }) | null;
  if (!response.ok || !data) throw new Error(data?.error?.message ?? "No se pudo completar la operación.");
  return data;
}

const TABS = [
  { id: "insumos", label: "Insumos" },
  { id: "instructivos", label: "Instructivos" },
  { id: "elaborar", label: "Elaboración" },
] as const;

export function ModuloInsumosClient({ canDeleteInstructions }: { canDeleteInstructions: boolean }) {
  const phone = useIsPhone();
  const [tab, setTab] = useState<(typeof TABS)[number]["id"]>("insumos");
  const [materials, setMaterials, known] = useRemembered<Material[]>("insumos", []);
  const [instructions, setInstructions] = useRemembered<Instruction[]>("instructivos", []);
  const [products, setProducts] = useRemembered<ProductOption[]>("instructivos-productos", []);
  const [search, setSearch] = useState("");
  const [onlyLow, setOnlyLow] = useState(false);
  const [selectedInstructionId, setSelectedInstructionId] = useState("");
  const [piecesText, setPiecesText] = useState("");
  const [projection, setProjection] = useState<Projection | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [viewing, setViewing] = useState<Instruction | null>(null);
  const [editing, setEditing] = useState<Instruction | null>(null);
  const [materialEditing, setMaterialEditing] = useState<Material | null | "new">(null);
  const [newProductId, setNewProductId] = useState("");
  const [editName, setEditName] = useState("");
  const [editText, setEditText] = useState("");
  const [editLines, setEditLines] = useState<LineDraft[]>([]);
  const [materialName, setMaterialName] = useState("");
  const [materialUnit, setMaterialUnit] = useState("kg");
  const [materialPrice, setMaterialPrice] = useState("");
  const [materialMinimum, setMaterialMinimum] = useState("");
  const [materialQuantity, setMaterialQuantity] = useState("");
  useTapAway(onlyLow, () => setOnlyLow(false));
  const [productions, setProductions] = useState<Production[]>([]);
  const [productionFrom, setProductionFrom] = useState("");
  const [productionTo, setProductionTo] = useState("");
  const [productionProductId, setProductionProductId] = useState("");
  const [includeArchivedProductions, setIncludeArchivedProductions] = useState(false);
  const [productionOffset, setProductionOffset] = useState(0);
  const [productionsHaveMore, setProductionsHaveMore] = useState(false);
  const [loadingProductions, setLoadingProductions] = useState(false);
  const projectionRequest = useRef(0);
  const productionRequest = useRef(0);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [materialResponse, instructionResponse] = await Promise.all([
        fetch("/api/modulo-insumos", { cache: "no-store" }),
        fetch("/api/modulo-insumos/instructivos", { cache: "no-store" }),
      ]);
      const [materialData, instructionData] = await Promise.all([
        responseData<{ insumos: Material[] }>(materialResponse),
        responseData<{ instructivos: Instruction[]; productos: ProductOption[]; materiales: Material[] }>(instructionResponse),
      ]);
      setMaterials(materialData.insumos);
      setInstructions(instructionData.instructivos);
      setProducts(instructionData.productos);
      if (!selectedInstructionId || !instructionData.instructivos.some((item) => item.id === selectedInstructionId && item.active)) {
        setSelectedInstructionId(instructionData.instructivos.find((item) => item.active)?.id ?? "");
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo cargar Insumos.");
    } finally {
      setLoading(false);
    }
  }, [selectedInstructionId, setInstructions, setMaterials, setProducts]);

  useEffect(() => { void refresh(); }, [refresh]);

  const loadProductions = useCallback(async (offset = 0, append = false) => {
    const requestId = ++productionRequest.current;
    setLoadingProductions(true);
    const params = new URLSearchParams({ offset: String(offset) });
    if (productionFrom) params.set("from", productionFrom);
    if (productionTo) params.set("to", productionTo);
    if (productionProductId) params.set("productId", productionProductId);
    if (includeArchivedProductions) params.set("archived", "true");
    try {
      const response = await fetch(`/api/modulo-insumos/elaboraciones?${params}`, { cache: "no-store" });
      const data = await responseData<{ elaboraciones: Production[]; hasMore: boolean; nextOffset: number | null }>(response);
      if (requestId !== productionRequest.current) return;
      setProductions((current) => append ? [...current, ...data.elaboraciones] : data.elaboraciones);
      setProductionOffset(data.nextOffset ?? offset + data.elaboraciones.length);
      setProductionsHaveMore(data.hasMore);
    } catch (caught) {
      if (requestId === productionRequest.current) setError(caught instanceof Error ? caught.message : "No se pudo cargar el historial.");
    } finally {
      if (requestId === productionRequest.current) setLoadingProductions(false);
    }
  }, [includeArchivedProductions, productionFrom, productionProductId, productionTo]);

  useEffect(() => { void loadProductions(0); }, [loadProductions]);

  const filteredMaterials = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("es-MX");
    // Primero lo que falta; el resto queda en orden alfabético.
    return materials
      .filter((material) => (!query || material.name.toLocaleLowerCase("es-MX").includes(query)) && (!onlyLow || isLow(material)))
      .sort((a, b) => Number(isLow(b)) - Number(isLow(a)));
  }, [materials, search, onlyLow]);
  const summary = useMemo(() => materials.reduce((sum, material) => {
    const value = valueOf(material);
    return { valueCents: sum.valueCents + (value ?? 0), low: sum.low + Number(isLow(material)), unpriced: sum.unpriced + Number(value === null) };
  }, { valueCents: 0, low: 0, unpriced: 0 }), [materials]);
  /** En qué instructivos activos se usa cada insumo y para cuántas piezas alcanza. */
  const usage = useMemo(() => {
    const map = new Map<string, Usage[]>();
    const stock = new Map(materials.map((material) => [material.id, material.currentQuantity]));
    for (const instruction of instructions.filter((item) => item.active)) {
      const needs = new Map<string, number>();
      for (const line of instruction.lines) {
        const quantity = decimal(line.quantity ?? "");
        if (line.materialId && quantity) needs.set(line.materialId, (needs.get(line.materialId) ?? 0) + quantity * (1 + (decimal(line.wastePercent ?? "") ?? 0) / 100));
      }
      for (const [materialId, need] of needs) {
        const available = stock.get(materialId);
        map.set(materialId, [...(map.get(materialId) ?? []), { name: instruction.name, pieces: available == null ? null : Math.max(0, Math.floor(available / need)) }]);
      }
    }
    return map;
  }, [materials, instructions]);
  const activeInstructions = useMemo(() => instructions.filter((item) => item.active), [instructions]);
  const selectedInstruction = activeInstructions.find((item) => item.id === selectedInstructionId) ?? null;
  const editingLinesForUi = useMemo(() => editLines, [editLines]);

  useEffect(() => {
    const requestId = ++projectionRequest.current;
    if (!selectedInstructionId) {
      setProjection(null);
      return;
    }
    const rawPieces = piecesText.trim();
    if (rawPieces && (!/^\d+$/.test(rawPieces) || Number(rawPieces) > 1_000_000)) {
      setProjection(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch("/api/modulo-insumos/proyeccion", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ instructionId: selectedInstructionId, pieces: rawPieces ? Number(rawPieces) : null }),
        });
        const data = await responseData<{ projection: Projection }>(response);
        if (requestId === projectionRequest.current) setProjection(data.projection);
      } catch {
        if (requestId === projectionRequest.current) setProjection(null);
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [selectedInstructionId, piecesText, materials]);

  async function crearInstructivo() {
    if (!newProductId) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/modulo-insumos/instructivos", {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ productId: newProductId }),
      });
      const data = await responseData<{ instructivo: Instruction }>(response);
      setNotice(data.instructivo.lines.length ? "Receta copiada al módulo como una nueva versión; la receta original quedó intacta." : "Instructivo creado. Agrega insumos y cantidades para completarlo.");
      setNewProductId("");
      await refresh();
      setSelectedInstructionId(data.instructivo.id);
      setEditing(data.instructivo);
      setEditName(data.instructivo.name);
      setEditText(data.instructivo.instructionsText);
      setEditLines(data.instructivo.lines.map((line) => ({
        id: line.id, materialId: line.materialId ?? "", quantity: line.quantity ?? "", wastePercent: line.wastePercent ?? "",
      })));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo crear el instructivo.");
    } finally {
      setSaving(false);
    }
  }

  async function duplicarInstructivo(instruction: Instruction) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/modulo-insumos/instructivos/${instruction.id}/duplicate`, { method: "POST" });
      const data = await responseData<{ instructivo: Instruction }>(response);
      await refresh();
      setSelectedInstructionId(data.instructivo.id);
      setNotice("Instructivo duplicado. La copia tiene su propia versión del módulo.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo duplicar.");
    } finally {
      setSaving(false);
    }
  }

  function abrirEdicion(instruction: Instruction) {
    setEditing(instruction);
    setEditName(instruction.name);
    setEditText(instruction.instructionsText);
    setEditLines(instruction.lines.map((line) => ({
      id: line.id, materialId: line.materialId ?? "", quantity: line.quantity ?? "", wastePercent: line.wastePercent ?? "",
    })));
  }

  function agregarLinea() {
    const material = materials.find((item) => item.active);
    if (!material) {
      setError("Primero agrega un insumo al catálogo del módulo.");
      return;
    }
    setEditLines((lines) => [...lines, { materialId: material.id, quantity: "", wastePercent: "" }]);
  }

  async function guardarInstructivo() {
    if (!editing) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/modulo-insumos/instructivos/${editing.id}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          expectedVersion: editing.version,
          name: editName,
          instructionsText: editText,
          lines: editLines.map((line) => ({
            ...(line.id ? { id: line.id } : {}),
            materialId: line.materialId,
            quantity: decimal(line.quantity),
            wastePercent: decimal(line.wastePercent),
          })),
        }),
      });
      const data = await responseData<{ instructivo: Instruction }>(response);
      setEditing(null);
      setNotice(`Cambios guardados como versión ${data.instructivo.version}. La receta original del catálogo no se modificó.`);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo guardar la versión.");
    } finally {
      setSaving(false);
    }
  }

  async function borrarInstructivo(instruction: Instruction) {
    if (!(await confirmAction({ title: `¿Borrar «${instruction.name}»?`, description: "Se borra con todas sus versiones y no se puede recuperar. Lo que ya elaboraste con él y tus existencias no cambian.", confirmLabel: "Borrar" }))) return;
    try {
      await responseData(await fetch(`/api/modulo-insumos/instructivos/${instruction.id}`, { method: "DELETE" }));
      if (selectedInstructionId === instruction.id) setSelectedInstructionId("");
      setNotice(`Se borró «${instruction.name}».`);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo borrar el instructivo.");
    }
  }

  async function cambiarActivo(instruction: Instruction) {
    const active = !instruction.active;
    if (!active && !(await confirmAction({ title: `¿Desactivar «${instruction.name}»?`, description: "Se conservarán todas sus versiones.", confirmLabel: "Desactivar" }))) return;
    try {
      const response = await fetch(`/api/modulo-insumos/instructivos/${instruction.id}`, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ active }),
      });
      await responseData(response);
      if (!active && selectedInstructionId === instruction.id) setSelectedInstructionId("");
      setNotice(active ? "Instructivo reactivado." : "Instructivo desactivado; su historial se conserva.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo actualizar el instructivo.");
    }
  }

  function abrirMaterial(material: Material | null) {
    setMaterialEditing(material ?? "new");
    setMaterialName(material?.name ?? "");
    setMaterialUnit(material?.unit ?? "kg");
    setMaterialPrice(material?.unitPriceCents == null ? "" : (material.unitPriceCents / 100).toFixed(2));
    setMaterialMinimum(material?.minimumQuantity == null ? "" : String(material.minimumQuantity));
    setMaterialQuantity(material?.currentQuantity == null ? "" : String(material.currentQuantity));
  }

  async function guardarMaterial() {
    const price = decimal(materialPrice);
    const minimum = decimal(materialMinimum);
    const quantity = decimal(materialQuantity);
    setSaving(true);
    setError(null);
    try {
      const editingExisting = materialEditing && materialEditing !== "new";
      const url = editingExisting ? `/api/modulo-insumos/insumos/${materialEditing.id}` : "/api/modulo-insumos";
      const method = editingExisting ? "PATCH" : "POST";
      const payload = editingExisting
        ? { name: materialName.trim(), unitPriceCents: price == null ? null : Math.round(price * 100), minimumQuantity: minimum, ...(quantity == null ? {} : { targetQuantity: quantity }) }
        : { name: materialName.trim(), unit: materialUnit.trim(), unitPriceCents: price == null ? null : Math.round(price * 100), minimumQuantity: minimum, openingQuantity: quantity };
      const response = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
      await responseData(response);
      setMaterialEditing(null);
      setNotice(editingExisting ? "Insumo actualizado; el cambio de existencia quedó registrado en su historial." : "Insumo agregado al catálogo del módulo.");
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo guardar el insumo.");
    } finally {
      setSaving(false);
    }
  }

  async function eliminarInsumo(material: Material) {
    const accepted = (await confirmAction({ title: `¿Eliminar «${material.name}»?`, description: "Si ya tiene movimientos registrados no se borrará: quedará desactivado para conservar el historial.", confirmLabel: "Eliminar insumo", tone: "danger" }));
    if (!accepted) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/modulo-insumos/insumos/${material.id}`, { method: "DELETE" });
      const result = await responseData<{ ok: boolean; deleted: boolean; archived: boolean }>(response);
      setNotice(result.deleted
        ? `«${material.name}» se eliminó del catálogo.`
        : `«${material.name}» tiene historial: se desactivó en lugar de borrarse.`);
      await refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo eliminar el insumo.");
    } finally {
      setSaving(false);
    }
  }

  const projectionCanRegister = Boolean(
    projection && piecesText.trim() && Number.isInteger(Number(piecesText))
    && projection.lineas.length > 0 && projection.incompletos.length === 0
    && projection.lineas.every((line) => line.existenciaAntes !== null && line.estado !== "insuficiente")
  );

  async function registrarElaboracion() {
    if (!selectedInstruction || !projectionCanRegister || !projection) return;
    const pieces = Number(piecesText);
    const accepted = (await confirmAction({ title: `¿Registrar ${pieces} pieza${pieces === 1 ? "" : "s"} de «${selectedInstruction.name}»?`, description: "Se registrará el consumo con merma en el inventario de Insumos del módulo. El inventario de productos terminados no se modifica.", confirmLabel: "Registrar" }));
    if (!accepted) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/modulo-insumos/elaboraciones", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ instructionId: selectedInstruction.id, pieces, idempotencyKey: window.crypto.randomUUID() }),
      });
      const data = await responseData<{ duplicate: boolean; productionId: string }>(response);
      setNotice(data.duplicate ? "Esta operación ya estaba registrada; no se volvió a descontar." : "Elaboración registrada en el módulo de Insumos.");
      await refresh();
      await loadProductions(0);
      setProjection(await responseData<{ projection: Projection }>(await fetch("/api/modulo-insumos/proyeccion", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ instructionId: selectedInstruction.id, pieces }),
      })).then((result) => result.projection));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "No se pudo registrar la elaboración.");
    } finally {
      setSaving(false);
    }
  }

  async function archiveProduction(production: Production) {
    const archived = !production.archivedAt;
    const action = archived ? "archivar" : "restaurar";
    if (!(await confirmAction({ title: `¿${archived ? "Archivar" : "Restaurar"} el registro de ${production.pieces} piezas de «${production.productName}»?`, description: "El historial y el consumo de inventario se conservarán.", confirmLabel: archived ? "Archivar" : "Restaurar" }))) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/modulo-insumos/elaboraciones/${production.id}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ archived }),
      });
      await responseData(response);
      setNotice(archived ? "Elaboración archivada; el consumo de insumos se conserva." : "Elaboración restaurada al historial activo.");
      await loadProductions(0);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : `No se pudo ${action} la elaboración.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <PageHeader
        module="Comercial · Insumos"
        title="Insumos"
        description="Controla lo que usas para fabricar y calcula cuánto cuesta y para cuántas piezas alcanza."
        actions={<AddButton onClick={() => abrirMaterial(null)}>Agregar insumo</AddButton>}
      >
        {tab === "insumos" && <ModuleSearch className="mt-3" value={search} onChange={setSearch} placeholder="Buscar insumo…" />}
        <div role="tablist" aria-label="Secciones de Insumos" className="-mb-3 mt-2 flex gap-1 overflow-x-auto sm:-mb-3.5">
          {TABS.map((item) => (
            <button key={item.id} type="button" role="tab" aria-selected={tab === item.id} onClick={() => setTab(item.id)} className={`min-h-11 shrink-0 whitespace-nowrap border-b-2 px-3 text-sm font-semibold ${tab === item.id ? "border-brand text-foreground" : "border-transparent text-text-2 hover:text-foreground"}`}>{item.label}</button>
          ))}
        </div>
      </PageHeader>

      <div className="flex-1 overflow-auto p-4 sm:p-6">
        {error && <div role="alert" className="form-status--danger mb-4 rounded-xl border px-4 py-3 text-sm">{error}<button className="ml-2 underline" onClick={() => setError(null)}>Cerrar</button></div>}
        {notice && <div role="status" className="form-status--success mb-4 rounded-xl border px-4 py-3 text-sm">{notice}<button className="ml-2 underline" onClick={() => setNotice(null)}>Cerrar</button></div>}

        {tab === "insumos" && materials.length > 0 && (
          <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3" data-materials-summary>
            <Summary label="Valor en existencia" value={money(summary.valueCents)} note={summary.unpriced ? `${summary.unpriced} sin precio o existencia` : undefined} />
            <Summary label="Por reabastecer" value={String(summary.low)} tone={summary.low ? "text-danger-text" : undefined} active={onlyLow} onClick={summary.low ? () => setOnlyLow((value) => !value) : undefined} />
            {!phone && <Summary label="Insumos" value={String(materials.length)} />}
          </div>
        )}
        <div>
          <section className={`${phone ? "" : "form-dialog-section"} min-w-0 ${tab === "insumos" ? "" : "hidden"}`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3 max-md:hidden">
              <div><h2 className="form-dialog-section-title">Catálogo de insumos</h2><p className="mt-1 text-xs max-md:hidden text-muted-foreground">Existencias del módulo; no son el stock de productos terminados.</p></div>
              <span className="max-md:hidden rounded-full bg-info-tint px-3 py-1 text-xs font-semibold text-info-text">{materials.length} insumos</span>
            </div>
            {loading && !known ? <Loading label="Cargando insumos…" /> : filteredMaterials.length === 0 ? (
              search.trim() && materials.length > 0 ? (
                <EmptyState icon={Beaker} title={`Ningún insumo coincide con «${search.trim()}»`} action={<Button size="sm" variant="outline" onClick={() => setSearch("")}>Quitar búsqueda</Button>} />
              ) : (
                <EmptyState icon={Beaker} title="Aún no hay insumos registrados" description="Crea uno con su existencia inicial, o elige un producto en Instructivos para traer su receta." action={<Button size="sm" onClick={() => abrirMaterial(null)}>Crear insumo</Button>} />
              )
            ) : phone ? (
              <PhoneList data-materials="">
                {filteredMaterials.map((material) => (
                  <PhoneRow
                    key={material.id}
                    icon={Beaker}
                    label={`Editar cantidad de inventario de ${material.name}`}
                    title={material.name}
                    fields={[
                      { label: "Quedan", value: material.currentQuantity === null ? "Sin capturar" : `${numberText(material.currentQuantity, 2)} ${material.unit}` },
                      { label: "Mínimo", value: material.minimumQuantity === null ? "Sin mínimo" : `${numberText(material.minimumQuantity, 2)} ${material.unit}` },
                      reach(usage.get(material.id) ?? []),
                    ]}
                    pills={isLow(material) ? <Pill tone="danger">Falta comprar</Pill> : undefined}
                    value={material.unitPriceCents === null ? "—" : money(material.unitPriceCents)}
                    valueNote={`por ${material.unit}`}
                    onOpen={() => abrirMaterial(material)}
                  />
                ))}
              </PhoneList>
            ) : (
              <ul className="space-y-2" data-materials>
                {filteredMaterials.map((material) => (
                  <MaterialCard
                    key={material.id}
                    material={material}
                    usedIn={usage.get(material.id) ?? []}
                    disabled={saving}
                    onOpen={() => abrirMaterial(material)}
                    onDelete={() => void eliminarInsumo(material)}
                  />
                ))}
              </ul>
            )}
          </section>

          <div className="min-w-0 space-y-5">
            <section className={`form-dialog-section ${tab === "instructivos" ? "" : "hidden"}`}>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="form-dialog-section-title">Instructivos</h2><p className="mt-1 text-xs text-muted-foreground">La receta del catálogo se lee como base; las ediciones se guardan como versiones propias.</p></div>
                <div className="flex items-center gap-2">
                  <select className="h-10 max-w-[230px] rounded-xl border border-input bg-background px-3 text-sm" value={newProductId} onChange={(event) => setNewProductId(event.target.value)} aria-label="Producto para crear instructivo">
                    <option value="">Elegir producto…</option>
                    {products.map((product) => <option key={product.id} value={product.id}>{product.name} {product.recipeLines ? `· ${product.recipeLines} insumos` : "· sin receta"}</option>)}
                  </select>
                  <Button size="sm" disabled={!newProductId || saving} onClick={() => void crearInstructivo()}><Plus className="mr-1.5 h-4 w-4" />Crear</Button>
                </div>
              </div>
              {instructions.length === 0 ? <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">Crea un instructivo desde un producto del catálogo. Si tiene receta, se copiará aquí sin modificar la original.</p> : (
                <div className="space-y-2">
                  {instructions.map((instruction) => <div key={instruction.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${instruction.active ? "bg-card" : "bg-subtle opacity-70"}`}>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{instruction.name}</p>
                      <DataFields layout="lines" className="mt-1" items={[
                        { label: "Producto", value: instruction.productName ?? "Sin vincular" },
                        { label: "Versión", value: instruction.version },
                        { label: "Insumos", value: instruction.lines.length },
                      ]} />
                      <p className="mt-0.5 text-[11px] text-muted-foreground">{lastUpdated(instruction.updatedAt)}</p>
                      {instruction.sourceChanged && <p className="mt-1 text-xs text-warning-text">La receta del catálogo cambió; esta versión del módulo conserva su propia copia.</p>}
                      {(!instruction.lines.length || instruction.lines.some((line) => line.quantity === null || line.wastePercent === null)) && <Badge className="mt-1" variant="warning">Incompleto</Badge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button size="sm" variant="outline" onClick={() => setViewing(instruction)}><Eye className="mr-1.5 h-3.5 w-3.5" />Ver</Button>
                      <Button size="sm" variant="outline" onClick={() => abrirEdicion(instruction)}><Pencil className="mr-1.5 h-3.5 w-3.5" />Editar</Button>
                      <Button size="icon" variant="ghost" aria-label={`Duplicar ${instruction.name}`} onClick={() => void duplicarInstructivo(instruction)}><Copy className="h-4 w-4" /></Button>
                      <Button size="sm" variant="ghost" onClick={() => void cambiarActivo(instruction)}>{instruction.active ? "Desactivar" : "Activar"}</Button>
                      {canDeleteInstructions && <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Borrar ${instruction.name}`} onClick={() => void borrarInstructivo(instruction)}><Trash2 className="h-4 w-4" /></Button>}
                    </div>
                  </div>)}
                </div>
              )}
            </section>

            <section className={`form-dialog-section ${tab === "elaborar" ? "" : "hidden"}`}>
              <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                <div><h2 className="form-dialog-section-title">Elaboración por unidad</h2><p className="mt-1 text-xs text-muted-foreground">Proyección de consumo con merma; no cambia existencias hasta registrar.</p></div>
                <label className="grid gap-1 text-sm font-medium">
                  <span>Piezas elaboradas (x)</span>
                  <NumberInput className="w-44 text-right tabular-nums" decimals={0} min={0} value={piecesText} onValueChange={setPiecesText} placeholder="0" />
                </label>
              </div>
              <div className="mb-4 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                <label className="grid gap-1 text-sm font-medium"><span>Instructivo</span>
                  <select className="h-11 rounded-xl border border-input bg-background px-3 text-sm" value={selectedInstructionId} onChange={(event) => setSelectedInstructionId(event.target.value)}>
                    <option value="">Selecciona un instructivo…</option>
                    {activeInstructions.map((instruction) => <option key={instruction.id} value={instruction.id}>{instruction.name}</option>)}
                  </select>
                </label>
                <div className="flex items-end"><Button disabled={!projectionCanRegister || saving} onClick={() => void registrarElaboracion()}><Factory className="mr-2 h-4 w-4" />{saving ? "Registrando…" : "Registrar elaboración"}</Button></div>
              </div>
              {!selectedInstructionId ? <p className="rounded-xl bg-subtle p-4 text-sm text-muted-foreground">Selecciona un instructivo para proyectar el consumo.</p> : !piecesText.trim() ? <p className="rounded-xl bg-warning-tint p-4 text-sm text-warning-text">Captura una cantidad entera de piezas para calcular la proyección.</p> : !projection ? <p className="rounded-xl bg-subtle p-4 text-sm text-muted-foreground">Calculando…</p> : (
                <>
                  {projection.incompletos.length > 0 && <p className="form-status--warning mb-3 rounded-xl border px-4 py-3 text-sm">Instructivo incompleto. Completa cantidad, precio y merma de: {projection.incompletos.join(", ")}.</p>}
                  {projection.lineas.some((line) => line.existenciaAntes === null) && (
                    <p className="form-status--warning mb-3 rounded-xl border px-4 py-3 text-sm">
                      Para registrar el consumo, captura la existencia inicial de: {projection.lineas.filter((line) => line.existenciaAntes === null).map((line) => line.nombre).join(", ")}. Usa el botón «Capturar» en cada fila; después de guardar, la proyección se actualizará.
                    </p>
                  )}
                  <div className="overflow-x-auto rounded-xl border">
                    <table className="w-full min-w-[1000px] text-left text-xs">
                      <thead className="bg-subtle text-[10px] uppercase tracking-wide text-muted-foreground"><tr>
                        <th className="px-3 py-2">Insumo</th><th className="px-3 py-2 text-right">Estándar</th><th className="px-3 py-2 text-right">Con merma</th><th className="px-3 py-2 text-right">Antes</th><th className="px-3 py-2 text-right">Restante</th><th className="px-3 py-2 text-right">% restante</th><th className="px-3 py-2 text-right">Piezas extra</th><th className="px-3 py-2">Estado</th>
                      </tr></thead>
                      <tbody>{projection.lineas.map((line) => <tr key={line.id} className="border-t">
                        <td className="px-3 py-2 font-semibold text-info-text">{line.nombre}<span className="ml-1 font-normal text-muted-foreground">({line.unidad})</span></td>
                        <td className="bg-subtle/60 px-3 py-2 text-right tabular-nums">{numberText(line.necesarioEstandar)} {line.necesarioEstandar === null ? "" : line.unidad}</td>
                        <td className="bg-subtle/60 px-3 py-2 text-right tabular-nums">{numberText(line.usadoConMerma)} {line.usadoConMerma === null ? "" : line.unidad}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{numberText(line.existenciaAntes)} {line.existenciaAntes === null ? "" : line.unidad}</td>
                        <td className={`px-3 py-2 text-right font-semibold tabular-nums ${line.estado === "insuficiente" ? "text-danger-text" : ""}`}>{numberText(line.existenciaRestante)} {line.existenciaRestante === null ? "" : line.unidad}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{line.porcentajeRestante === null ? "—" : `${numberText(line.porcentajeRestante, 2)}%`}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{numberText(line.piezasAdicionales, 0)}</td>
                         <td className="px-3 py-2"><div className="flex flex-wrap items-center gap-2">{line.estado === "insuficiente" ? <Badge variant="destructive">Insuficiente</Badge> : line.estado === "bajo_minimo" ? <Badge variant="warning">Por debajo del mínimo</Badge> : line.estado === "sin_existencia" ? <Badge variant="secondary">Existencia sin capturar</Badge> : <Badge variant="success">OK</Badge>}{line.existenciaAntes === null && line.materialId && <Button type="button" size="sm" variant="outline" disabled={saving} onClick={() => { const material = materials.find((item) => item.id === line.materialId); if (material) abrirMaterial(material); }}>Capturar</Button>}</div></td>
                      </tr>)}</tbody>
                    </table>
                  </div>
                  <div className="mt-4 grid gap-3 sm:grid-cols-3">
                    <Metric label="Costo de lo elaborado" value={money(projection.costoElaboracionCentavos)} tone="success" />
                    <Metric label="Costo económico de merma" value={money(projection.costoMermaCentavos)} tone="warning" />
                    <Metric label="Insumo limitante" value={projection.insumoLimitante ? `${projection.insumoLimitante.nombre} · ${numberText(projection.insumoLimitante.piezas, 0)} piezas` : "—"} tone="info" />
                  </div>
                  <p className="mt-3 rounded-xl bg-subtle px-4 py-3 text-xs text-muted-foreground">Proyección de solo lectura. Registrar añade una elaboración y sus movimientos al módulo; no modifica el stock de productos terminados.</p>
                </>
              )}
            </section>

            <section className={`form-dialog-section ${tab === "elaborar" ? "" : "hidden"}`} data-elaboration-history>
              <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="form-dialog-section-title">Historial de elaboraciones</h2>
                  <p className="mt-1 text-xs text-muted-foreground">Consulta consumos registrados; archivar sólo oculta el registro, no revierte el inventario.</p>
                </div>
                <Badge variant="outline">{productions.length}{productionsHaveMore ? "+" : ""} registros</Badge>
              </div>
              <div className="mb-4 grid gap-3 sm:grid-cols-2">
                <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">Desde<Input aria-label="Filtrar elaboraciones desde" type="date" value={productionFrom} onChange={(event) => setProductionFrom(event.target.value)} /></label>
                <label className="grid min-w-0 gap-1 text-xs font-medium text-muted-foreground">Hasta<Input aria-label="Filtrar elaboraciones hasta" type="date" value={productionTo} onChange={(event) => setProductionTo(event.target.value)} /></label>
                <label className="grid gap-1 text-xs font-medium text-muted-foreground">Producto<select aria-label="Filtrar elaboraciones por producto" className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={productionProductId} onChange={(event) => setProductionProductId(event.target.value)}><option value="">Todos los productos</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
                <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" checked={includeArchivedProductions} onChange={(event) => setIncludeArchivedProductions(event.target.checked)} className="h-4 w-4 accent-primary" />Incluir archivadas</label>
              </div>
              {loadingProductions && productions.length === 0 ? <p role="status" className="text-sm text-muted-foreground">Cargando historial…</p> : productions.length === 0 ? (
                <p className="rounded-xl border border-dashed p-5 text-sm text-muted-foreground">No hay elaboraciones con estos filtros.</p>
              ) : (
                <div className="space-y-2">
                  {productions.map((production) => <article key={production.id} className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 ${production.archivedAt ? "bg-subtle opacity-75" : "bg-card"}`}>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold">{production.productName}</h3>
                        {production.archivedAt && <Badge variant="secondary">Archivada</Badge>}
                      </div>
                      <p className="mt-0.5 text-xs text-text-2">{new Date(production.createdAt).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}</p>
                      <DataFields className="mt-2" columns={4} items={[
                        { label: "Instructivo", value: production.instructionName },
                        { label: "Piezas", value: production.pieces },
                        { label: "Costo", value: money(production.costCents) },
                        { label: "Merma", value: money(production.wasteCostCents) },
                      ]} />
                    </div>
                    <Button type="button" size="sm" variant={production.archivedAt ? "outline" : "ghost"} disabled={saving} onClick={() => void archiveProduction(production)}>
                      {production.archivedAt ? "Restaurar" : "Archivar"}
                    </Button>
                  </article>)}
                  {productionsHaveMore && <div className="flex justify-center pt-2"><Button type="button" variant="outline" disabled={loadingProductions} onClick={() => void loadProductions(productionOffset, true)}>{loadingProductions ? "Cargando…" : "Cargar más"}</Button></div>}
                </div>
              )}
            </section>
          </div>
        </div>
      </div>

      {viewing && <InstructionView instruction={viewing} onClose={() => setViewing(null)} />}
      {editing && <InstructionEditor
        instruction={editing} materials={materials} saving={saving} name={editName} text={editText} lines={editingLinesForUi}
        onName={setEditName} onText={setEditText} onLines={setEditLines} onAddLine={agregarLinea} onSave={() => void guardarInstructivo()} onClose={() => setEditing(null)}
      />}
      {materialEditing !== null && <MaterialEditor
        material={materialEditing === "new" ? null : materialEditing} saving={saving} name={materialName} unit={materialUnit} price={materialPrice} minimum={materialMinimum} quantity={materialQuantity}
        onName={setMaterialName} onUnit={setMaterialUnit} onPrice={setMaterialPrice} onMinimum={setMaterialMinimum} onQuantity={setMaterialQuantity} onSave={() => void guardarMaterial()} onClose={() => setMaterialEditing(null)}
        onDelete={materialEditing === "new" ? undefined : () => { const target = materialEditing; setMaterialEditing(null); void eliminarInsumo(target); }}
      />}
    </div>
  );
}

function Summary({ label, value, note, tone, active, onClick }: { label: string; value: string; note?: string; tone?: string; active?: boolean; onClick?: () => void }) {
  const body = (
    <>
      <span className="block text-xs text-text-2">{label}</span>
      <strong className={`mt-0.5 block break-words text-base tabular-nums sm:text-xl ${tone ?? ""}`}>{value}</strong>
      {note && <span className="block text-[11px] text-text-3">{note}</span>}
    </>
  );
  const style = `min-w-0 rounded-xl border bg-card p-3 text-left ${active ? "border-foreground" : ""}`;
  return onClick
    ? <button type="button" aria-pressed={active} onClick={onClick} className={`${style} hover:bg-accent`}>{body}</button>
    : <div className={style}>{body}</div>;
}

/** Para cuántas piezas alcanza, según el instructivo que se queda corto primero. */
function reach(usedIn: Usage[]): DataField | null {
  const first = usedIn.reduce<Usage | null>((worst, item) => (item.pieces !== null && (worst?.pieces == null || item.pieces < worst.pieces) ? item : worst), null);
  return first ? { label: "Alcanza para", value: `${numberText(first.pieces, 0)} de ${first.name}` } : null;
}

/** Un insumo: se toca para corregirlo. */
function MaterialCard({ material, usedIn, disabled, onOpen, onDelete }: { material: Material; usedIn: Usage[]; disabled: boolean; onOpen: () => void; onDelete: () => void }) {
  const low = isLow(material);
  const { currentQuantity: stock, minimumQuantity: minimum } = material;
  const value = valueOf(material);
  // La barra se llena al doble del mínimo: a la mitad, ya toca reabastecer.
  const level = stock !== null && minimum ? Math.min(100, Math.max(0, (stock / (minimum * 2)) * 100)) : null;
  const first = usedIn.reduce<Usage | null>((worst, item) => (item.pieces !== null && (worst?.pieces == null || item.pieces < worst.pieces) ? item : worst), null);
  return (
    <li className={`rounded-xl border bg-card ${low ? "border-danger-soft" : ""}`}>
      <button type="button" onClick={onOpen} aria-label={`Editar cantidad de inventario de ${material.name}`} className="block w-full rounded-xl p-3 text-left hover:bg-accent">
        <span className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 break-words text-sm font-bold">{material.name}</span>
          <span className={`shrink-0 whitespace-nowrap text-base font-bold tabular-nums ${low ? "text-danger-text" : ""}`}>
            {stock === null ? "Sin capturar" : `${numberText(stock, 2)} ${material.unit}`}
          </span>
        </span>
        {level !== null && (
          <span aria-hidden className="mt-2 block h-1.5 overflow-hidden rounded-full bg-subtle">
            <span className={`block h-full rounded-full ${low ? "bg-danger" : "bg-success"}`} style={{ width: `${level}%` }} />
          </span>
        )}
        {low && <strong className="mt-2 block text-xs text-danger-text">Reabastecer</strong>}
        <DataFields className="mt-2" columns={3} items={[
          { label: "Mínimo", value: minimum === null ? "Sin mínimo" : `${numberText(minimum, 2)} ${material.unit}` },
          { label: `Precio por ${material.unit}`, value: material.unitPriceCents === null ? "Sin precio" : money(material.unitPriceCents) },
          value !== null && { label: "Valor total", value: money(value) },
        ]} />
        <span className="mt-1 block text-xs text-text-3">
          {usedIn.length === 0 ? "No se usa en ningún instructivo activo"
            : first ? <>Alcanza para <strong className="text-text-2">{numberText(first.pieces, 0)}</strong> de {first.name}{usedIn.length > 1 ? ` y se usa en ${usedIn.length - 1} más` : ""}</>
              : `Se usa en ${usedIn.map((item) => item.name).join(", ")}`}
        </span>
      </button>
      <div className="flex items-center justify-between gap-2 border-t px-3 py-1">
        <span className="text-[11px] text-text-3">{lastUpdated(material.updatedAt)}</span>
        <Button type="button" size="sm" variant="ghost" disabled={disabled} className="text-danger-text" onClick={onDelete}>Eliminar</Button>
      </div>
    </li>
  );
}

function Metric({ label, value, tone }: { label: string; value: string; tone: "success" | "warning" | "info" }) {
  const classes = tone === "success" ? "bg-success-tint text-success-text" : tone === "warning" ? "bg-warning-tint text-warning-text" : "bg-info-tint text-info-text";
  return <div className={`rounded-xl px-4 py-3 ${classes}`}><p className="text-[11px] font-semibold uppercase tracking-wide opacity-80">{label}</p><p className="mt-1 font-bold tabular-nums">{value}</p></div>;
}

function InstructionView({ instruction, onClose }: { instruction: Instruction; onClose: () => void }) {
  return <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label={`Instructivo ${instruction.name}`} className="form-dialog-shell my-auto max-w-3xl" onClick={(event) => event.stopPropagation()}>
      <header className="form-dialog-header"><div><h2 className="form-dialog-title">{instruction.name}</h2><p className="mt-1 text-sm text-muted-foreground">{instruction.productName ?? "Sin producto vinculado"} · Versión {instruction.version}</p></div><button aria-label="Cerrar" onClick={onClose} className="rounded-full p-2 text-muted-foreground hover:bg-bg-hover"><X /></button></header>
      <div className="form-dialog-scroll space-y-4">
        <section className="form-dialog-section"><h3 className="form-dialog-section-title">Insumos por pieza</h3><div className="mt-3 divide-y" data-instruction-lines>{instruction.lines.length ? instruction.lines.map((line) => <div key={line.id} className="py-3">
          <p className="break-words text-[15px] font-semibold leading-snug">{line.name}</p>
          <DataFields className="mt-1.5" columns={3} items={[
            { label: "Cantidad", value: `${numberText(decimal(line.quantity ?? ""))} ${line.unit}` },
            { label: "Merma", value: line.wastePercent == null ? "Sin capturar" : `${numberText(Number(line.wastePercent), 2)}%`, tone: line.wastePercent == null ? "text-warning-text" : undefined },
            { label: `Precio por ${line.unit}`, value: money(line.unitPriceCents) },
          ]} />
        </div>) : <p className="mt-2 text-sm text-muted-foreground">No tiene insumos. Edítalo para completarlo.</p>}</div></section>
        <section className="form-dialog-section"><h3 className="form-dialog-section-title">Pasos y notas</h3><p className="mt-3 whitespace-pre-wrap text-sm leading-relaxed">{instruction.instructionsText || "Sin pasos capturados."}</p></section>
        <p className="form-status--info rounded-xl border px-4 py-3 text-xs">Versión propia de Insumos. La receta original del catálogo se conserva sin cambios.</p>
      </div>
      <footer className="form-dialog-footer"><Button variant="outline" onClick={onClose}>Cerrar</Button></footer>
    </section>
  </div>;
}

function InstructionEditor({
  instruction, materials, saving, name, text, lines, onName, onText, onLines, onAddLine, onSave, onClose,
}: {
  instruction: Instruction;
  materials: Material[];
  saving: boolean;
  name: string;
  text: string;
  lines: LineDraft[];
  onName: (value: string) => void;
  onText: (value: string) => void;
  onLines: (lines: LineDraft[]) => void;
  onAddLine: () => void;
  onSave: () => void;
  onClose: () => void;
}) {
  return <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label={`Editar instructivo ${instruction.name}`} className="form-dialog-shell my-auto max-w-4xl" onClick={(event) => event.stopPropagation()}>
      <header className="form-dialog-header"><div><h2 className="form-dialog-title">Editar instructivo</h2><p className="mt-1 text-sm text-muted-foreground">Guarda una versión nueva sin modificar la receta original.</p></div><button type="button" aria-label="Cerrar" onClick={onClose} className="rounded-full p-2 text-muted-foreground hover:bg-bg-hover"><X /></button></header>
      <div className="form-dialog-scroll space-y-4">
        {instruction.sourceChanged && <p className="form-status--warning rounded-xl border px-4 py-3 text-sm">La receta actual del catálogo cambió desde la importación. Esta edición conserva la versión existente del módulo.</p>}
        <section className="form-dialog-section space-y-3"><h3 className="form-dialog-section-title">Datos del instructivo</h3><label className="grid gap-1.5 text-sm font-medium">Nombre<Input value={name} onChange={(event) => onName(event.target.value)} /></label><label className="grid gap-1.5 text-sm font-medium">Pasos y notas<Textarea rows={5} value={text} onChange={(event) => onText(event.target.value)} placeholder="Describe el orden de elaboración, tiempos y cuidados…" /></label></section>
        <section className="form-dialog-section"><div className="flex items-center justify-between gap-2"><h3 className="form-dialog-section-title">Lista de insumos</h3><Button size="sm" variant="outline" onClick={onAddLine}><Plus className="mr-1 h-4 w-4" />Agregar insumo</Button></div>
          {!lines.length ? <p className="mt-3 text-sm text-muted-foreground">Instructivo incompleto: agrega al menos un insumo.</p> : <div className="mt-3 space-y-3">{lines.map((line, index) => {
            const material = materials.find((item) => item.id === line.materialId);
            return <div key={line.id ?? `new-${index}`} className="space-y-3 rounded-xl border bg-subtle/40 p-4">
              <div className="flex items-start justify-between gap-3">
                <label className="grid min-w-0 flex-1 gap-1 text-xs font-semibold">
                  Insumo
                  <select className="h-11 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={line.materialId} onChange={(event) => onLines(lines.map((row, at) => at === index ? { ...row, materialId: event.target.value } : row))}>
                    <option value="">Selecciona un insumo…</option>
                    {materials.map((option) => <option key={option.id} value={option.id}>{option.name} · {option.unit}</option>)}
                  </select>
                </label>
                <Button type="button" size="icon" variant="ghost" aria-label={`Quitar ${material?.name ?? "insumo"}`} className="mt-5 shrink-0 text-danger-text" onClick={() => onLines(lines.filter((_, at) => at !== index))}><X className="h-4 w-4" /></Button>
              </div>
              <div className="grid gap-4 sm:grid-cols-3">
                <label className="grid gap-1 text-xs font-semibold">
                  Cantidad por pieza (q) {material ? `· ${material.unit}` : ""}
                  <NumberInput className="h-11 w-full rounded-lg border border-input bg-background px-3 text-right text-sm tabular-nums text-foreground" decimals={4} min={0} value={line.quantity} onValueChange={(quantity) => onLines(lines.map((row, at) => at === index ? { ...row, quantity } : row))} placeholder="0.000" />
                  <span className="text-[10px] font-normal text-muted-foreground">Lo que se usa para fabricar 1 pieza.</span>
                </label>
                <label className="grid gap-1 text-xs font-semibold">
                  Merma (%)
                  <input className="h-11 w-full rounded-lg border border-input bg-background px-3 text-right text-sm tabular-nums text-foreground" type="number" inputMode="decimal" min="0" max="100" step="0.01" value={line.wastePercent} onChange={(event) => onLines(lines.map((row, at) => at === index ? { ...row, wastePercent: event.target.value } : row))} placeholder="Ej. 4" />
                  <span className="text-[10px] font-normal text-muted-foreground">Escribe 4 para 4 %; vacío = incompleto.</span>
                </label>
                <div className="grid content-start gap-1 text-xs font-semibold text-info-text">
                  Precio maestro
                  <span className="flex h-11 w-full items-center justify-end rounded-lg bg-info-tint px-3 text-sm font-bold tabular-nums text-foreground">{material ? money(material.unitPriceCents) : "—"}</span>
                  <span className="text-[10px] font-normal text-muted-foreground">Se toma del catálogo de insumos.</span>
                </div>
              </div>
            </div>;
          })}</div>}
        </section>
      </div>
      <footer className="form-dialog-footer"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={saving || !name.trim()} onClick={onSave}>{saving ? "Guardando…" : `Guardar versión ${instruction.version + 1}`}</Button></footer>
    </section>
  </div>;
}

function MaterialEditor({
  material, saving, name, unit, price, minimum, quantity, onName, onUnit, onPrice, onMinimum, onQuantity, onSave, onClose, onDelete,
}: {
  material: Material | null;
  saving: boolean;
  name: string;
  unit: string;
  price: string;
  minimum: string;
  quantity: string;
  onName: (value: string) => void;
  onUnit: (value: string) => void;
  onPrice: (value: string) => void;
  onMinimum: (value: string) => void;
  onQuantity: (value: string) => void;
  onSave: () => void;
  onClose: () => void;
  onDelete?: () => void;
}) {
  return <div className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4" onClick={onClose}>
    <section role="dialog" aria-modal="true" aria-label={material ? `Editar insumo ${material.name}` : "Agregar insumo"} className="form-dialog-shell my-auto max-w-2xl" onClick={(event) => event.stopPropagation()}>
      <header className="form-dialog-header"><div><h2 className="form-dialog-title">{material ? "Existencia del insumo" : "Agregar insumo"}</h2><p className="mt-1 text-sm text-muted-foreground">Los movimientos quedan en el módulo, separados del stock de productos terminados.</p></div><button type="button" aria-label="Cerrar" onClick={onClose} className="rounded-full p-2 text-muted-foreground hover:bg-bg-hover"><X /></button></header>
      <div className="form-dialog-scroll"><section className="form-dialog-section grid gap-4 sm:grid-cols-2">
        <label className="grid gap-1.5 text-sm font-medium">Nombre<input className="h-11 rounded-xl border border-input bg-background px-3" value={name} onChange={(event) => onName(event.target.value)} placeholder="Fragancia" /></label>
        <label className="grid gap-1.5 text-sm font-medium">Unidad<input className="h-11 rounded-xl border border-input bg-background px-3" value={unit} disabled={Boolean(material)} onChange={(event) => onUnit(event.target.value)} placeholder="kg, l, pza" /></label>
        <label className="grid gap-1.5 text-sm font-medium">Precio por unidad (MXN)<NumberInput className="h-11 rounded-xl border border-input bg-background px-3 text-right tabular-nums text-foreground" min={0} value={price} onValueChange={onPrice} placeholder="Sin capturar" /></label>
        <label className="grid gap-1.5 text-sm font-medium">Existencia mínima<NumberInput className="h-11 rounded-xl border border-input bg-background px-3 text-right tabular-nums text-foreground" decimals={4} min={0} value={minimum} onValueChange={onMinimum} placeholder="Sin capturar" /></label>
        <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">{material ? "Existencia actual" : "Existencia inicial"}<NumberInput className="h-11 rounded-xl border border-input bg-background px-3 text-right tabular-nums text-foreground" decimals={4} min={0} value={quantity} onValueChange={onQuantity} placeholder={material ? "Deja vacío para conservar" : "Sin capturar"} />{material && <span className="text-[11px] font-normal text-muted-foreground">Al guardar se registra sólo la diferencia como movimiento; nunca se altera el stock de catálogo.</span>}</label>
      </section>{onDelete && <Button variant="outline" className="mt-4 h-11 w-full border-danger-soft text-danger-text md:hidden" disabled={saving} onClick={onDelete}>Eliminar insumo</Button>}</div>
      <footer className="form-dialog-footer"><Button variant="outline" onClick={onClose}>Cancelar</Button><Button disabled={saving || !name.trim() || !unit.trim()} onClick={onSave}>{saving ? "Guardando…" : material ? "Guardar movimiento" : "Crear insumo"}</Button></footer>
    </section>
  </div>;
}
