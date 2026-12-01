"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bath,
  BedDouble,
  Car,
  Download,
  ImageOff,
  MapPin,
  Package,
  Pencil,
  Plus,
  Ruler,
  Send,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { ContactAvatar } from "@/components/avatar";
import { LoadError } from "@/components/load-error";
import type { ProductImageDto } from "@/lib/catalog/dto";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { webHref } from "@/lib/safe-url";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ImportInventoryDialog } from "@/components/catalog/import-inventory-dialog";
import { ProductCosts } from "@/components/catalog/product-costs";
import { ProductImages } from "@/components/catalog/product-images";
import { SendProductDialog } from "@/components/catalog/send-product-dialog";
import { marginOf } from "@/lib/catalog/cost";
import { INVENTARIO_ESTADOS, INVENTARIO_TIPOS } from "@/lib/catalog-schema";
import { PageHeader } from "@/components/page-header";

interface Product {
  id: string;
  name: string;
  tipo: "producto" | "inmueble";
  estado: "disponible" | "reservado" | "vendido" | "rentado" | "retirado";
  description: string | null;
  caracteristicas: Record<string, string> | null;
  price: number;
  currency: string | null;
  shortDescription: string | null;
  websiteUrl: string | null;
  stock: number | null;
  available: boolean;
  /** Portada resuelta por el servidor: null si el producto no tiene fotos. */
  primaryImage: ProductImageDto | null;
  /** Galería completa de la ficha, en el orden definido por el negocio. */
  images: ProductImageDto[];
  /** null = sin receta de costos; NO es «cuesta 0». */
  costSummary: { totalCostCents: number; lineCount: number } | null;
}

function ProductGallery({ product }: { product: Product }) {
  const images = product.images ?? (product.primaryImage ? [product.primaryImage] : []);
  const [active, setActive] = useState(0);
  const [broken, setBroken] = useState<Record<number, boolean>>({});
  const safeIndex = Math.min(active, Math.max(0, images.length - 1));
  const current = images[safeIndex];

  if (!current || broken[safeIndex]) {
    return (
      <div className="relative flex h-40 flex-col items-center justify-center gap-1 border-b bg-subtle text-xs text-text-3">
        <ImageOff className="h-5 w-5" aria-hidden />
        Sin fotografía
        <span className="absolute bottom-2 left-2 font-semibold text-foreground">
          {formatMXN(product.price)}
        </span>
        <span className="absolute bottom-2 right-2 rounded bg-background/80 px-1.5 py-0.5 text-[10px]">
          {productCode(product)}
        </span>
      </div>
    );
  }

  return (
    <div data-inventario-galeria>
      <div className="relative h-40 w-full overflow-hidden border-b bg-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element -- la foto vive en MEDIA_DIR con dimensiones arbitrarias y el negocio la sube ya comprimida; pasarla por el optimizador recodifica en cada petición y invalida la caché cada vez que cambia la portada. */}
        <img
          src={current.url}
          alt={current.altText ?? product.name}
          width={current.width ?? undefined}
          height={current.height ?? undefined}
          loading="lazy"
          onError={() => setBroken((prev) => ({ ...prev, [safeIndex]: true }))}
          className="h-full w-full object-cover"
        />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          <Badge variant="default" className="text-[10px]">{productOperation(product)}</Badge>
          <Badge variant={inventoryStatusVariant(product.estado)} className="text-[10px]">{product.estado}</Badge>
        </div>
        <div className="absolute bottom-2 left-2 text-white drop-shadow">
          <p className="text-[11px] uppercase tracking-wide">{productOperation(product)}</p>
          <p className="text-lg font-bold tabular-nums">{formatMXN(product.price)}</p>
        </div>
        <span className="absolute bottom-2 right-2 rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-medium">
          {productCode(product)}
        </span>
      </div>
      {images.length > 1 && (
        <div className="flex gap-1 border-b px-2 py-1.5">
          {images.slice(0, 5).map((image, index) => (
            <button
              key={image.id}
              type="button"
              aria-label={`Ver foto ${index + 1} de ${product.name}`}
              aria-pressed={index === safeIndex}
              onClick={() => setActive(index)}
              className="h-8 w-8 shrink-0 overflow-hidden rounded-sm border"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- misma razón que la imagen principal. */}
              <img src={image.url} alt="" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function formatMXN(amount: number): string {
  return new Intl.NumberFormat("es-MX", {
    style: "currency",
    currency: "MXN",
  }).format(amount / 100);
}

function charValue(product: Product, keys: string[]): string | null {
  const characteristics = product.caracteristicas ?? {};
  const normalized = Object.entries(characteristics).map(([key, value]) => [
    key.trim().toLowerCase(),
    value,
  ] as const);
  for (const key of keys) {
    const found = normalized.find(([candidate]) => candidate === key.toLowerCase());
    if (found?.[1]) return found[1];
  }
  return null;
}

function productCode(product: Product): string {
  return charValue(product, ["código", "codigo", "code"]) ?? product.id.slice(-8).toUpperCase();
}

function productOperation(product: Product): string {
  return charValue(product, ["operación", "operacion", "operation"]) ?? "Venta";
}

function productLocation(product: Product): string {
  return charValue(product, ["ubicación", "ubicacion", "location", "ciudad"]) ?? "Sin ubicación";
}

function productAdvisor(product: Product): string {
  return charValue(product, ["asesor", "advisor", "agente"]) ?? "Sin asesor asignado";
}

function inventoryStatusVariant(estado: string): "success" | "warning" | "secondary" | "destructive" {
  const value = estado.toLowerCase();
  if (value === "disponible") return "success";
  if (value === "reservado") return "warning";
  if (value === "retirado") return "destructive";
  return "secondary";
}

function productSpecs(product: Product): Array<{ label: string; value: string; icon: typeof BedDouble }> {
  return [
    { label: "Recs", value: charValue(product, ["recámaras", "recamaras", "recs"]) ?? "—", icon: BedDouble },
    { label: "Baños", value: charValue(product, ["baños", "banos"]) ?? "—", icon: Bath },
    { label: "Autos", value: charValue(product, ["autos", "estacionamiento"]) ?? "—", icon: Car },
    { label: "m²", value: charValue(product, ["m²", "m2", "superficie"]) ?? "—", icon: Ruler },
  ];
}

const SELECT_CLASS =
  "h-10 w-full rounded-xl border border-outline-variant bg-surface-bright px-3 text-sm font-medium text-on-surface shadow-sm transition-all focus:border-primary focus:outline-none focus:ring-2 focus:ring-outline";

const EMPTY_FORM = {
  name: "",
  tipo: "inmueble" as (typeof INVENTARIO_TIPOS)[number],
  estado: "disponible" as (typeof INVENTARIO_ESTADOS)[number],
  code: "",
  operacion: "Venta",
  subtipo: "",
  calle: "",
  numero: "",
  colonia: "",
  cp: "",
  ciudad: "",
  estadoDir: "",
  recamaras: "",
  banos: "",
  autos: "",
  superficie: "",
  terreno: "",
  antiguedad: "",
  descripcion: "",
  precio: "",
  moneda: "MXN",
  comision: "",
  honorarios: "",
  agencia: "",
  asesor: "",
  websiteUrl: "",
  videoUrl: "",
  shortDescription: "",
  caracteristicas: "",
  stock: "",
};

type FormState = typeof EMPTY_FORM;
type FormStep = "esencial" | "detalles" | "multimedia" | "publicacion";
const FORM_STEPS: Array<{ id: FormStep; label: string }> = [
  { id: "esencial", label: "Lo esencial" },
  { id: "detalles", label: "Detalles" },
  { id: "multimedia", label: "Multimedia" },
  { id: "publicacion", label: "Publicación" },
];

const PROPERTY_SUBTIPOS = ["Casa", "Departamento", "Terreno", "Local comercial", "Oficina", "Bodega", "Quinta", "Otro"];
const PROPERTY_OPERACIONES = ["Venta", "Renta"];

/** Inventario a payload: vacío = sin control (null). */
function stockPayload(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : null;
}

function caracteristicasText(value: Record<string, string> | null): string {
  if (!value) return "";
  return Object.entries(value).map(([key, item]) => `${key}: ${item}`).join("\n");
}

function parseCaracteristicas(value: string): Record<string, string> | null {
  const result: Record<string, string> = {};
  for (const line of value.split("\n")) {
    const separator = line.indexOf(":");
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    const item = line.slice(separator + 1).trim();
    if (key) result[key] = item;
  }
  return Object.keys(result).length > 0 ? result : null;
}

const FORM_CHAR_KEYS: Record<keyof FormState, string | null> = {
  name: null,
  tipo: null,
  estado: null,
  code: "Código",
  operacion: "Operación",
  subtipo: "Subtipo",
  calle: "Calle",
  numero: "Número",
  colonia: "Colonia",
  cp: "Código postal",
  ciudad: "Ciudad",
  estadoDir: "Estado",
  recamaras: "Recámaras",
  banos: "Baños",
  autos: "Autos",
  superficie: "Superficie",
  terreno: "Terreno",
  antiguedad: "Antigüedad",
  descripcion: null,
  precio: null,
  moneda: "Moneda",
  comision: "Comisión",
  honorarios: "Honorarios",
  agencia: "Agencia",
  asesor: "Asesor",
  websiteUrl: null,
  videoUrl: "Video",
  shortDescription: null,
  caracteristicas: null,
  stock: null,
};

function formFromProduct(product: Product): FormState {
  const get = (...keys: string[]) => charValue(product, keys) ?? "";
  return {
    name: product.name,
    tipo: product.tipo ?? "producto",
    estado: product.estado ?? "disponible",
    code: get("código", "codigo", "code") || product.id.slice(-8).toUpperCase(),
    operacion: get("operación", "operacion", "operation") || "Venta",
    subtipo: get("subtipo", "tipo de propiedad", "property type"),
    calle: get("calle", "street"),
    numero: get("número", "numero", "number"),
    colonia: get("colonia", "neighborhood"),
    cp: get("código postal", "codigo postal", "cp", "zip"),
    ciudad: get("ciudad", "city"),
    estadoDir: get("estado", "state"),
    recamaras: get("recámaras", "recamaras", "recs"),
    banos: get("baños", "banos"),
    autos: get("autos", "estacionamiento"),
    superficie: get("m²", "m2", "superficie"),
    terreno: get("terreno", "terreno m2"),
    antiguedad: get("antigüedad", "antiguedad"),
    descripcion: product.description ?? "",
    precio: (product.price / 100).toFixed(2),
    moneda: get("moneda", "currency") || product.currency || "MXN",
    comision: get("comisión", "comision"),
    honorarios: get("honorarios"),
    agencia: get("agencia", "anunciante", "agency"),
    asesor: get("asesor", "advisor", "agente") || productAdvisorDefault(product),
    websiteUrl: product.websiteUrl ?? "",
    videoUrl: get("video", "video url"),
    shortDescription: product.shortDescription ?? "",
    caracteristicas: caracteristicasText(product.caracteristicas ?? null),
    stock: product.stock === null ? "" : String(product.stock),
  };
}

function productAdvisorDefault(product: Product): string {
  return charValue(product, ["asesor", "advisor", "agente"]) ?? "Sin asesor asignado";
}

function characteristicsFromForm(form: FormState): Record<string, string> {
  const base = parseCaracteristicas(form.caracteristicas) ?? {};
  for (const [key, value] of Object.entries(form)) {
    const label = FORM_CHAR_KEYS[key as keyof FormState];
    if (!label || !value.trim()) continue;
    base[label] = value.trim();
  }
  return base;
}

/**
 * Precio del formulario en centavos, para la receta.
 *
 * La receta necesita el precio que el negocio está tecleando, no el guardado,
 * para que el margen se mueva mientras se edita. Lo que no entra —vacío, texto,
 * negativo— se toma como 0 y la pantalla dice «sin precio» en vez de calcular un
 * margen sobre una cifra inválida.
 */
function priceCentsOf(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : 0;
}

export function CatalogClient({ compact = false, onClose }: { compact?: boolean; onClose?: () => void }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [listFailed, setListFailed] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formStep, setFormStep] = useState<FormStep>("esencial");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [sendingProduct, setSendingProduct] = useState<Product | null>(null);
  const [query, setQuery] = useState("");
  const [operacion, setOperacion] = useState("todas");
  const [tipoFilter, setTipoFilter] = useState("todos");
  const [ubicacion, setUbicacion] = useState("");
  const [precioMin, setPrecioMin] = useState("");
  const [precioMax, setPrecioMax] = useState("");
  const [estatus, setEstatus] = useState("todos");
  const [asesor, setAsesor] = useState("todos");
  const [view, setView] = useState<"tarjetas" | "tabla" | "resumen">("tarjetas");
  const [prospectos, setProspectos] = useState(0);

  const refetch = useCallback(async () => {
    const res = await fetch("/api/catalog").catch(() => null);
    if (!res?.ok) {
      setListFailed(true);
      return;
    }
    const data = (await res.json()) as { products: Product[] };
    setProducts(data.products);
    setListFailed(false);
  }, []);

  useEffect(() => { void refetch(); }, [refetch]);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/pipeline/stats").catch(() => null);
      if (!res?.ok) return;
      const data = (await res.json().catch(() => null)) as { leads?: number } | null;
      setProspectos(data?.leads ?? 0);
    })();
  }, []);

  function closeNew() {
    setShowNew(false);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setFormStep("esencial");
    setFormError("");
  }

  function editProduct(product: Product) {
    setEditingId(product.id);
    setForm(formFromProduct(product));
    setFormStep("esencial");
    setFormError("");
    setShowNew(true);
  }

  async function saveProduct() {
    if (!form.name.trim() || !form.precio) return;
    setSaving(true);
    setFormError("");
    const characteristics = characteristicsFromForm(form);
    try {
      const response = await fetch(editingId ? `/api/catalog/${editingId}` : "/api/catalog", {
        method: editingId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          tipo: form.tipo,
          estado: form.estado,
          description: form.descripcion.trim() || null,
          caracteristicas: Object.keys(characteristics).length > 0 ? characteristics : null,
          price: Math.round(Number(form.precio) * 100),
          shortDescription: form.shortDescription || null,
          websiteUrl: form.websiteUrl.trim() || null,
          stock: stockPayload(form.stock),
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setFormError(data?.error?.message ?? "No se pudo guardar el producto.");
        return;
      }
      closeNew();
      await refetch();
    } catch {
      setFormError("No se pudo guardar el producto por un error de red.");
    } finally {
      setSaving(false);
    }
  }

  async function deleteProduct(id: string) {
    await fetch(`/api/catalog/${id}`, { method: "DELETE" }).catch(() => null);
    void refetch();
  }

  const filtered = products.filter((product) => {
    const text = `${product.name} ${product.description ?? ""} ${productCode(product)} ${productLocation(product)}`.toLowerCase();
    if (query.trim() && !text.includes(query.trim().toLowerCase())) return false;
    if (operacion !== "todas" && productOperation(product).toLowerCase() !== operacion) return false;
    if (tipoFilter !== "todos" && product.tipo !== tipoFilter) return false;
    if (ubicacion.trim() && !productLocation(product).toLowerCase().includes(ubicacion.trim().toLowerCase())) return false;
    if (estatus !== "todos" && product.estado !== estatus) return false;
    if (asesor !== "todos" && productAdvisor(product) !== asesor) return false;
    const min = precioMin ? Number(precioMin) * 100 : null;
    const max = precioMax ? Number(precioMax) * 100 : null;
    if (min !== null && product.price < min) return false;
    if (max !== null && product.price > max) return false;
    return true;
  });

  const activas = products.filter((product) => product.estado === "disponible").length;
  const enCierre = products.filter((product) =>
    ["reservado", "vendido", "rentado"].includes(product.estado)
  ).length;
  const valorPortafolio = products
    .filter((product) => ["disponible", "reservado"].includes(product.estado))
    .reduce((total, product) => total + product.price, 0);
  const ventas = products.filter((product) => productOperation(product).toLowerCase() === "venta");
  const ticketPromedio = ventas.length
    ? Math.round(ventas.reduce((total, product) => total + product.price, 0) / ventas.length)
    : 0;
  const comisiones = Math.round(valorPortafolio * 0.05);
  const asesores = Array.from(new Set(products.map(productAdvisor))).filter((name) => name !== "Sin asesor asignado");

  function resetFilters() {
    setQuery("");
    setOperacion("todas");
    setTipoFilter("todos");
    setUbicacion("");
    setPrecioMin("");
    setPrecioMax("");
    setEstatus("todos");
    setAsesor("todos");
  }

  return (
    <div className={`flex h-full flex-col ${compact ? "min-h-[70dvh]" : ""}`}>
      <PageHeader
        module="Comercial · Inventario"
        title={compact ? "Inventario" : "Inventario de Propiedades"}
        description={
          compact
            ? undefined
            : "Supervisión integral de activos residenciales, corporativos y macro lotes con analítica transaccional en tiempo real."
        }
        actions={
          <>
            {!compact && (
              <div className="flex items-center gap-1" role="group" aria-label="Vista del inventario">
                <Button size="sm" variant={view === "tarjetas" ? "default" : "outline"} onClick={() => setView("tarjetas")}>
                  Tarjetas
                </Button>
                <Button size="sm" variant={view === "tabla" ? "default" : "outline"} onClick={() => setView("tabla")}>
                  Tabla
                </Button>
              </div>
            )}
            <Button size="sm" variant="outline" onClick={() => { window.location.href = "/api/catalog/export"; }}>
              <Download className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              {compact ? "Exportar" : "Ficha Resumen"}
            </Button>
            {!compact && (
              <Button size="sm" variant="outline" onClick={() => setShowImport(true)}>
                <Upload className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
                Importar
              </Button>
            )}
            <Button size="sm" onClick={() => { setEditingId(null); setForm(EMPTY_FORM); setFormStep("esencial"); setFormError(""); setShowNew(true); }}>
              <Plus className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              {compact ? "Nuevo producto" : "Registrar nueva propiedad"}
            </Button>
            {onClose && <Button size="sm" variant="ghost" onClick={onClose}>Cerrar</Button>}
          </>
        }
      >
        {!compact && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge variant="success">{activas} Activas</Badge>
            <Badge variant="secondary">{enCierre} En cierre</Badge>
          </div>
        )}
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {!compact && (
          <>
            <div data-inventario-kpis className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Valor portafolio</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xl font-bold tabular-nums">{formatMXN(valorPortafolio)}</p>
                  <p className="text-[11px] text-muted-foreground">Activos disponibles y en cierre</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Ticket promedio venta</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xl font-bold tabular-nums">{formatMXN(ticketPromedio)}</p>
                  <p className="text-[11px] text-muted-foreground">{ventas.length} operaciones de venta</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Prospectos activos</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xl font-bold tabular-nums">{prospectos}</p>
                  <p className="text-[11px] text-muted-foreground">En el pipeline comercial</p>
                </CardContent>
              </Card>
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-xs font-medium text-muted-foreground">Comisiones proyectadas</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xl font-bold tabular-nums">{formatMXN(comisiones)}</p>
                  <p className="text-[11px] text-muted-foreground">5.0% sobre el portafolio</p>
                </CardContent>
              </Card>
            </div>

            <div data-inventario-filtros className="mb-4 space-y-3 rounded-xl border p-3">
              <div className="relative">
                <Input
                  aria-label="Buscar en inventario"
                  placeholder="Buscar por título, código, colonia, calle o características…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  className="w-full pl-3"
                />
              </div>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
                <div className="space-y-1">
                  <Label htmlFor="inv-operacion">Operación</Label>
                  <select id="inv-operacion" value={operacion} onChange={(e) => setOperacion(e.target.value)} className={SELECT_CLASS}>
                    <option value="todas">Todas</option>
                    <option value="venta">En Venta</option>
                    <option value="renta">En Renta</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-tipo">Inmueble</Label>
                  <select id="inv-tipo" value={tipoFilter} onChange={(e) => setTipoFilter(e.target.value)} className={SELECT_CLASS}>
                    <option value="todos">Todos los tipos</option>
                    {INVENTARIO_TIPOS.map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-ubicacion">Ubicación</Label>
                  <Input id="inv-ubicacion" value={ubicacion} onChange={(e) => setUbicacion(e.target.value)} placeholder="Tijuana, Rosarito…" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-min">Precio mínimo</Label>
                  <Input id="inv-min" type="number" min="0" value={precioMin} onChange={(e) => setPrecioMin(e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-max">Precio máximo</Label>
                  <Input id="inv-max" type="number" min="0" value={precioMax} onChange={(e) => setPrecioMax(e.target.value)} placeholder="0" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-estatus">Estatus</Label>
                  <select id="inv-estatus" value={estatus} onChange={(e) => setEstatus(e.target.value)} className={SELECT_CLASS}>
                    <option value="todos">Todos</option>
                    {INVENTARIO_ESTADOS.map((estado) => <option key={estado} value={estado}>{estado}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="inv-asesor">Asesor asignado</Label>
                  <select id="inv-asesor" value={asesor} onChange={(e) => setAsesor(e.target.value)} className={SELECT_CLASS}>
                    <option value="todos">Todos</option>
                    {asesores.map((nombre) => <option key={nombre} value={nombre}>{nombre}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={resetFilters} className="text-xs font-semibold underline">
                  Restablecer filtros
                </button>
              </div>
            </div>
          </>
        )}
        {listFailed && products.length === 0 ? (
          <LoadError
            message="No se pudo leer el inventario."
            detail="«Sin productos» sería otra cosa: la lista no llegó y el bot sí puede tener catálogo. Reintenta."
            onRetry={() => void refetch()}
          />
        ) : products.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
            <Package className="h-10 w-10 text-muted-foreground/40" />
            <p className="text-sm font-medium">Sin productos</p>
            <p className="max-w-sm text-xs text-muted-foreground">
              Agrega productos o servicios a tu inventario. El bot los usará para
              armar cotizaciones y responder disponibilidad.
            </p>
          </div>
        ) : view === "tabla" ? (
          <div data-inventario-tabla className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="kicker text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">Código</th>
                  <th className="px-3 py-2 font-medium">Nombre</th>
                  <th className="px-3 py-2 font-medium">Tipo</th>
                  <th className="px-3 py-2 font-medium">Estatus</th>
                  <th className="px-3 py-2 font-medium">Operación</th>
                  <th className="px-3 py-2 font-medium">Ubicación</th>
                  <th className="px-3 py-2 font-medium">Precio</th>
                  <th className="px-3 py-2 font-medium">Asesor</th>
                  <th className="px-3 py-2 font-medium">Ficha</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">{productCode(p)}</td>
                    <td className="px-3 py-2">{p.name}</td>
                    <td className="px-3 py-2">{p.tipo}</td>
                    <td className="px-3 py-2"><Badge variant={inventoryStatusVariant(p.estado)}>{p.estado}</Badge></td>
                    <td className="px-3 py-2">{productOperation(p)}</td>
                    <td className="px-3 py-2">{productLocation(p)}</td>
                    <td className="px-3 py-2 tabular-nums">{formatMXN(p.price)}</td>
                    <td className="px-3 py-2">{productAdvisor(p)}</td>
                    <td className="px-3 py-2">
                      <a href={`/api/catalog/${p.id}/ficha`} download className="underline">Descargar</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : view === "resumen" ? (
          <div data-inventario-resumen className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {INVENTARIO_ESTADOS.map((estado) => {
              const rows = filtered.filter((p) => p.estado === estado);
              const total = rows.reduce((sum, p) => sum + p.price, 0);
              return (
                <Card key={estado}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">{estado}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xl font-bold tabular-nums">{rows.length}</p>
                    <p className="text-[11px] text-muted-foreground">{formatMXN(total)}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((p) => (
              <li
                key={p.id}
                className="group relative flex flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md"
              >
                <ProductGallery product={p} />
                <div
                  data-inventario-tipo={p.tipo}
                  data-inventario-estado={p.estado}
                  className="flex flex-1 flex-col gap-2 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                        <span className="truncate">{productLocation(p)}</span>
                      </p>
                      <h3 className="mt-1 truncate text-sm font-semibold">{p.name}</h3>
                    </div>
                    <div className="flex shrink-0 gap-0.5">
                      <a
                        href={`/api/catalog/${p.id}/ficha`}
                        download
                        aria-label={`Descargar ficha de ${p.name}`}
                        title="Descargar ficha PDF"
                        className="rounded-md p-1.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      {!compact && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0"
                          onClick={() => setSendingProduct(p)}
                          aria-label={`Enviar ${p.name}`}
                          title="Enviar a un chat"
                        >
                          <Send className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0"
                        onClick={() => editProduct(p)}
                        aria-label={`Editar ${p.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 shrink-0 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
                        onClick={() => void deleteProduct(p.id)}
                        aria-label="Eliminar"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                  </div>

                  {p.description && (
                    <p className="text-xs text-muted-foreground line-clamp-2">{p.description}</p>
                  )}
                  {p.websiteUrl && (
                    <a
                      href={webHref(p.websiteUrl) ?? undefined}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate text-xs text-primary hover:underline"
                    >
                      {p.websiteUrl}
                    </a>
                  )}

                  <dl data-inventario-caracteristicas className="grid grid-cols-4 gap-1 rounded-lg bg-secondary/60 p-2 text-center text-[11px]">
                    {productSpecs(p).map((spec) => (
                      <div key={spec.label}>
                        <dt className="flex items-center justify-center gap-1 text-muted-foreground">
                          <spec.icon className="h-3 w-3" aria-hidden />
                          {spec.label}
                        </dt>
                        <dd className="font-semibold text-foreground">{spec.value}</dd>
                      </div>
                    ))}
                  </dl>

                  {p.costSummary && (
                    <p className="text-[11px] text-muted-foreground">
                      Costo: {formatMXN(p.costSummary.totalCostCents)} · Margen {marginOf(p.price, p.costSummary.totalCostCents).marginPct ?? "—"}%
                    </p>
                  )}

                  <div className="mt-auto flex items-center justify-between gap-2 border-t pt-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <ContactAvatar name={productAdvisor(p)} seed={p.id} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-medium">{productAdvisor(p)}</p>
                        <p className="text-[10px] text-muted-foreground">Asesor asignado</p>
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => { window.location.href = `/contacts?q=${encodeURIComponent(p.name)}`; }}
                    >
                      Expediente
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      {showNew && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay p-3 sm:p-6"
          onClick={closeNew}
        >
          <div
            className="w-full max-w-6xl rounded-2xl border bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b px-6 py-4">
              <div>
                <h3 className="text-lg font-semibold">{editingId ? "Editar propiedad" : "Agregar propiedad"}</h3>
                <p className="text-xs text-muted-foreground">Completa la ficha por pasos. Puedes guardar en cualquier momento.</p>
              </div>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={closeNew}>
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto border-b px-6 py-4" role="tablist" aria-label="Secciones de la ficha">
              {FORM_STEPS.map((step, index) => {
                const active = formStep === step.id;
                return (
                  <button
                    key={step.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setFormStep(step.id)}
                    className="flex shrink-0 items-center gap-2"
                  >
                    <span
                      className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold ${
                        active ? "bg-primary text-primary-foreground" : "bg-secondary text-muted-foreground"
                      }`}
                    >
                      {index + 1}
                    </span>
                    <span className={`text-sm ${active ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                      {step.label}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="grid gap-6 p-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-6">
                {formStep === "esencial" && (
                  <>
                    <section className="space-y-4">
                      <h4 className="text-base font-semibold">Datos generales</h4>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-tipo">Tipo de ficha</Label>
                          <select
                            id="prod-tipo"
                            aria-label="Tipo de ficha"
                            className={SELECT_CLASS}
                            value={form.tipo}
                            onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value as typeof f.tipo }))}
                          >
                            {INVENTARIO_TIPOS.map((tipo) => <option key={tipo} value={tipo}>{tipo}</option>)}
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-subtipo">Tipo de propiedad</Label>
                          <select
                            id="prod-subtipo"
                            aria-label="Tipo de propiedad"
                            className={SELECT_CLASS}
                            value={form.subtipo}
                            onChange={(e) => setForm((f) => ({ ...f, subtipo: e.target.value }))}
                          >
                            <option value="">Elige un tipo de propiedad</option>
                            {PROPERTY_SUBTIPOS.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                        <div className="space-y-1.5 sm:col-span-2">
                          <Label htmlFor="prod-name">Título del anuncio *</Label>
                          <Input
                            id="prod-name"
                            placeholder="Ej. Casa de 3 recámaras en venta"
                            value={form.name}
                            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                          />
                        </div>
                        <div className="space-y-1.5 sm:col-span-2">
                          <Label htmlFor="prod-description">Descripción del anuncio</Label>
                          <Textarea
                            id="prod-description"
                            rows={5}
                            placeholder="Describe la propiedad y lo que la hace destacar."
                            value={form.descripcion}
                            onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))}
                          />
                        </div>
                      </div>
                    </section>

                    <section className="space-y-4">
                      <h4 className="text-base font-semibold">Operación y precio</h4>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-operacion">Operación</Label>
                          <select
                            id="prod-operacion"
                            aria-label="Operación"
                            className={SELECT_CLASS}
                            value={form.operacion}
                            onChange={(e) => setForm((f) => ({ ...f, operacion: e.target.value }))}
                          >
                            {PROPERTY_OPERACIONES.map((o) => <option key={o} value={o}>{o}</option>)}
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-precio">Precio *</Label>
                          <Input
                            id="prod-precio"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="0.00"
                            value={form.precio}
                            onChange={(e) => setForm((f) => ({ ...f, precio: e.target.value }))}
                            onBlur={(e) => {
                              const val = parseFloat(e.target.value);
                              if (!isNaN(val)) setForm((f) => ({ ...f, precio: val.toFixed(2) }));
                            }}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-moneda">Moneda</Label>
                          <select
                            id="prod-moneda"
                            aria-label="Moneda"
                            className={SELECT_CLASS}
                            value={form.moneda}
                            onChange={(e) => setForm((f) => ({ ...f, moneda: e.target.value }))}
                          >
                            <option value="MXN">MXN</option>
                            <option value="USD">USD</option>
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-comision">Comisión (%)</Label>
                          <Input
                            id="prod-comision"
                            type="number"
                            min="0"
                            step="0.1"
                            placeholder="Ej. 5"
                            value={form.comision}
                            onChange={(e) => setForm((f) => ({ ...f, comision: e.target.value }))}
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-honorarios">Honorarios</Label>
                          <Input
                            id="prod-honorarios"
                            placeholder="Ej. 3% + IVA"
                            value={form.honorarios}
                            onChange={(e) => setForm((f) => ({ ...f, honorarios: e.target.value }))}
                          />
                        </div>
                      </div>
                    </section>

                    <section className="space-y-4">
                      <h4 className="text-base font-semibold">Ubicación</h4>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="space-y-1.5 sm:col-span-2"><Label htmlFor="prod-calle">Calle</Label><Input id="prod-calle" value={form.calle} onChange={(e) => setForm((f) => ({ ...f, calle: e.target.value }))} /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-numero">Número</Label><Input id="prod-numero" value={form.numero} onChange={(e) => setForm((f) => ({ ...f, numero: e.target.value }))} /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-cp">Código postal</Label><Input id="prod-cp" value={form.cp} onChange={(e) => setForm((f) => ({ ...f, cp: e.target.value }))} /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-colonia">Colonia</Label><Input id="prod-colonia" value={form.colonia} onChange={(e) => setForm((f) => ({ ...f, colonia: e.target.value }))} /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-ciudad">Ciudad</Label><Input id="prod-ciudad" value={form.ciudad} onChange={(e) => setForm((f) => ({ ...f, ciudad: e.target.value }))} /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-estado-dir">Estado</Label><Input id="prod-estado-dir" value={form.estadoDir} onChange={(e) => setForm((f) => ({ ...f, estadoDir: e.target.value }))} /></div>
                      </div>
                    </section>
                  </>
                )}

                {formStep === "detalles" && (
                  <>
                    <section className="space-y-4">
                      <h4 className="text-base font-semibold">Características principales</h4>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div className="space-y-1.5"><Label htmlFor="prod-recamaras">Recámaras</Label><Input id="prod-recamaras" value={form.recamaras} onChange={(e) => setForm((f) => ({ ...f, recamaras: e.target.value }))} placeholder="Ej. 3" /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-banos">Baños</Label><Input id="prod-banos" value={form.banos} onChange={(e) => setForm((f) => ({ ...f, banos: e.target.value }))} placeholder="Ej. 2.5" /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-autos">Autos</Label><Input id="prod-autos" value={form.autos} onChange={(e) => setForm((f) => ({ ...f, autos: e.target.value }))} placeholder="Ej. 2" /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-superficie">Superficie (m²)</Label><Input id="prod-superficie" value={form.superficie} onChange={(e) => setForm((f) => ({ ...f, superficie: e.target.value }))} placeholder="Ej. 180" /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-terreno">Terreno (m²)</Label><Input id="prod-terreno" value={form.terreno} onChange={(e) => setForm((f) => ({ ...f, terreno: e.target.value }))} placeholder="Ej. 250" /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-antiguedad">Antigüedad</Label><Input id="prod-antiguedad" value={form.antiguedad} onChange={(e) => setForm((f) => ({ ...f, antiguedad: e.target.value }))} placeholder="Ej. 10 años" /></div>
                      </div>
                    </section>
                    <section className="space-y-4">
                      <h4 className="text-base font-semibold">Ficha técnica</h4>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        <div className="space-y-1.5"><Label htmlFor="prod-code">Código</Label><Input id="prod-code" value={form.code} onChange={(e) => setForm((f) => ({ ...f, code: e.target.value }))} placeholder="Ej. EB-123456" /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-agencia">Agencia / anunciante</Label><Input id="prod-agencia" value={form.agencia} onChange={(e) => setForm((f) => ({ ...f, agencia: e.target.value }))} /></div>
                        <div className="space-y-1.5"><Label htmlFor="prod-asesor">Asesor</Label><Input id="prod-asesor" value={form.asesor} onChange={(e) => setForm((f) => ({ ...f, asesor: e.target.value }))} /></div>
                      </div>
                    </section>
                    <section className="space-y-1.5">
                      <Label htmlFor="prod-caracteristicas">Características adicionales</Label>
                      <Textarea
                        id="prod-caracteristicas"
                        aria-label="Características adicionales"
                        rows={6}
                        placeholder={"Una característica por línea: clave: valor\nEj. Piscina: Sí"}
                        value={form.caracteristicas}
                        onChange={(e) => setForm((f) => ({ ...f, caracteristicas: e.target.value }))}
                      />
                      <p className="text-xs text-muted-foreground">Se guardan tal cual y aparecen en la ficha PDF.</p>
                    </section>
                  </>
                )}

                {formStep === "multimedia" && (
                  <>
                    <section className="space-y-1.5">
                      <Label>Fotos de la propiedad</Label>
                      <p className="text-xs text-muted-foreground">Las fotos se suben solas, sin esperar a guardar la ficha.</p>
                      <ProductImages productId={editingId} productName={form.name.trim() || "propiedad"} />
                    </section>
                    <section className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="prod-video">URL de video</Label>
                        <Input id="prod-video" type="url" placeholder="https://…" value={form.videoUrl} onChange={(e) => setForm((f) => ({ ...f, videoUrl: e.target.value }))} />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="prod-url">URL del sitio web</Label>
                        <Input id="prod-url" type="url" placeholder="https://…" value={form.websiteUrl} onChange={(e) => setForm((f) => ({ ...f, websiteUrl: e.target.value }))} />
                      </div>
                    </section>
                  </>
                )}

                {formStep === "publicacion" && (
                  <>
                    <section className="grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="prod-estado">Estado</Label>
                        <select id="prod-estado" aria-label="Estado de la ficha" className={SELECT_CLASS} value={form.estado} onChange={(e) => setForm((f) => ({ ...f, estado: e.target.value as typeof f.estado }))}>
                          {INVENTARIO_ESTADOS.map((estado) => <option key={estado} value={estado}>{estado}</option>)}
                        </select>
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="prod-stock">Inventario (piezas)</Label>
                        <Input id="prod-stock" type="number" min="0" step="1" placeholder="Vacío = sin control" value={form.stock} onChange={(e) => setForm((f) => ({ ...f, stock: e.target.value }))} />
                      </div>
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="prod-short">Descripción corta para WhatsApp</Label>
                        <Input id="prod-short" maxLength={500} placeholder="Ej. Casa de 3 recámaras con jardín" value={form.shortDescription} onChange={(e) => setForm((f) => ({ ...f, shortDescription: e.target.value }))} />
                        <p className="text-right text-[10px] text-muted-foreground">{form.shortDescription.length}/500</p>
                      </div>
                    </section>
                    {form.tipo === "producto" && (
                      <section className="space-y-1.5">
                        <Label>Costos de producción</Label>
                        <p className="text-xs text-muted-foreground">Los insumos de una unidad; el costo y margen se calculan solos.</p>
                        <ProductCosts productId={editingId} productName={form.name.trim() || "producto"} priceCents={priceCentsOf(form.precio)} />
                      </section>
                    )}
                  </>
                )}

                {formError && <p role="alert" className="text-sm text-destructive">{formError}</p>}
              </div>

              <aside className="space-y-4 rounded-xl bg-subtle p-4">
                <h4 className="text-sm font-semibold">Resumen</h4>
                <div className="space-y-2 text-xs">
                  <p className="truncate font-medium">{form.name || "Sin título"}</p>
                  <p className="text-muted-foreground">{form.subtipo || form.tipo} · {form.operacion}</p>
                  <p className="text-lg font-bold tabular-nums">{form.precio ? formatMXN(Math.round(Number(form.precio) * 100)) : "—"} {form.moneda}</p>
                  <p className="text-muted-foreground">{[form.colonia, form.ciudad, form.estadoDir].filter(Boolean).join(", ") || "Sin ubicación"}</p>
                </div>
                <div className="grid grid-cols-4 gap-1 border-t pt-3 text-center text-[11px]">
                  {[
                    ["Recs", form.recamaras],
                    ["Baños", form.banos],
                    ["Autos", form.autos],
                    ["m²", form.superficie],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <p className="text-muted-foreground">{label}</p>
                      <p className="font-semibold">{value || "—"}</p>
                    </div>
                  ))}
                </div>
              </aside>
            </div>

            <div className="flex items-center justify-between gap-2 border-t px-6 py-4">
              <div className="flex gap-2">
                <Button variant="ghost" onClick={closeNew}>Cancelar</Button>
                {formStep !== "esencial" && (
                  <Button variant="outline" onClick={() => {
                    const index = FORM_STEPS.findIndex((s) => s.id === formStep);
                    setFormStep(FORM_STEPS[index - 1]!.id);
                  }}>Anterior</Button>
                )}
              </div>
              <div className="flex gap-2">
                {formStep !== "publicacion" ? (
                  <Button onClick={() => {
                    const index = FORM_STEPS.findIndex((s) => s.id === formStep);
                    setFormStep(FORM_STEPS[index + 1]!.id);
                  }}>Siguiente</Button>
                ) : (
                  <Button disabled={saving || !form.name.trim() || !form.precio} onClick={() => void saveProduct()}>
                    {saving ? "Guardando…" : editingId ? "Guardar cambios" : "Guardar propiedad"}
                  </Button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {showImport && (
        <ImportInventoryDialog
          onClose={() => setShowImport(false)}
          onImported={() => void refetch()}
        />
      )}

      {sendingProduct && (
        <SendProductDialog
          productId={sendingProduct.id}
          productName={sendingProduct.name}
          onClose={() => setSendingProduct(null)}
        />
      )}
    </div>
  );
}
