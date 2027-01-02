"use client";

import { lighterImage } from "@/lib/product-images";
import { useRemembered } from "@/lib/remembered";
import { formatMoneyCents } from "@/lib/money";
import { Loading } from "@/components/ui/loading";
import { EmptyState } from "@/components/ui/empty-state";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  Bath,
  BedDouble,
  Car,
  ChevronDown,
  CircleDollarSign,
  Camera,
  Download,
  FileText,
  Globe,
  Handshake,
  House,
  ImageOff,
  Images,
  Landmark,
  MapPin,
  Package,
  Pencil,
  PencilLine,
  Ruler,
  Save,
  Send,
  SlidersHorizontal,
  Trash2,
  Upload,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ProductImageDto } from "@/lib/catalog/dto";
import { Badge } from "@/components/ui/badge";
import type { CrmMember } from "@/components/member-picker";
import { ContactAvatar } from "@/components/avatar";
import { LoadError } from "@/components/load-error";
import { CollapsibleSection } from "@/components/ui/collapsible-section";
import { AddButton } from "@/components/ui/add-button";
import { useIsPhone } from "@/components/use-is-phone";
import { useProgressive } from "@/components/ui/progressive-list";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { webHref } from "@/lib/safe-url";
import { matchesAllTerms } from "@/lib/search";
import { clientApiFailure } from "@/lib/client-api-failure";
import { ContactPicker } from "@/components/contact-picker";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS, shortenText } from "@/lib/pdf-text-limits";
import { ImportInventoryDialog } from "@/components/catalog/import-inventory-dialog";
import { ProductCosts } from "@/components/catalog/product-costs";
import { createFichaVariant, ProductImages } from "@/components/catalog/product-images";
import { FormActionsMenu } from "@/components/catalog/form-actions-menu";
import { LinkImportDialog } from "@/components/catalog/link-import-dialog";
import { PendingPhotos } from "@/components/catalog/photo-tiles";
import { RegisterDialog, type RegisterOption } from "@/components/ui/register-options";
import type { LinkListing } from "@/lib/catalog/link-import";
import { SendProductDialog } from "@/components/catalog/send-product-dialog";
import { marginOf } from "@/lib/catalog/cost";
import { bathroomsInput, withCombinedBathrooms } from "@/lib/catalog/bathrooms";
import { FINANCING_OPTIONS, isFinancingSelected, parseFinancing, toggleFinancing } from "@/lib/catalog/financing";
import { inventoryCodeFromId } from "@/lib/catalog/code";
import { INVENTARIO_ESTADOS, INVENTARIO_TIPOS } from "@/lib/catalog-schema";
import type { InventoryMode } from "@/lib/inventory-settings";
import { PageHeader } from "@/components/page-header";
import { ModuleSearch } from "@/components/module-search";
import { teamRoleLabel } from "@/lib/auth/team-roles";
import { showProblem } from "@/components/ui/confirm";
import { cn } from "@/lib/utils";
import { InventoryInspector } from "@/components/catalog/inventory-inspector";
import { patchRecord } from "@/components/ui/inline-field";
import { DownloadMenu } from "@/components/catalog/download-menu";
import { FlyerDialog } from "@/components/catalog/flyer-dialog";
import { useOpenParam } from "@/lib/use-open-param";
import { ShareInventory } from "@/components/catalog/share-inventory";
import type { InventoryLanding, MyLanding, PropertyPage } from "@/lib/inventory-landing";
import { PropertySubmissions } from "./property-submissions";
import { LocationPicker, type PropertyLocation } from "@/components/catalog/location-picker";

interface Product {
  id: string;
  name: string;
  tipo: "producto" | "inmueble";
  estado: (typeof INVENTARIO_ESTADOS)[number];
  description: string | null;
  caracteristicas: Record<string, string> | null;
  price: number;
  currency: string | null;
  shortDescription: string | null;
  websiteUrl: string | null;
  stock: number | null;
  commissionRateBps: number | null;
  commissionAmountCents?: number | null;
  assignedUserId: string | null;
  supplierId: string | null;
  supplierName?: string | null;
  available: boolean;
  /** Portada resuelta por el servidor: null si el producto no tiene fotos. */
  primaryImage: ProductImageDto | null;
  /** Galería completa de la ficha, en el orden definido por el negocio. */
  images: ProductImageDto[];
  /** Página pública de la propiedad; null en productos. */
  webPage?: PropertyPage | null;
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
          {formatPrice(product.price, product.currency)}
        </span>
        <span className="absolute bottom-2 right-2 rounded bg-background px-1.5 py-0.5 text-[10px]">
          {productCode(product)}
        </span>
      </div>
    );
  }

  return (
    <div data-inventario-galeria>
      <div className="relative aspect-[16/9] w-full overflow-hidden border-b bg-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element -- la foto vive en MEDIA_DIR con dimensiones arbitrarias y el negocio la sube ya comprimida; pasarla por el optimizador recodifica en cada petición y invalida la caché cada vez que cambia la portada. */}
        <img
           src={lighterImage(current.fichaUrl ?? current.url, "preview")}
          alt={current.altText ?? product.name}
          width={current.width ?? undefined}
          height={current.height ?? undefined}
          loading="lazy"
          onError={() => setBroken((prev) => ({ ...prev, [safeIndex]: true }))}
          className="h-full w-full object-cover"
        />
        <div className="absolute left-2 top-2 flex flex-wrap gap-1">
          <Badge variant="default" className="text-[10px]">{productOperation(product)}</Badge>
          <InventoryStatusPill estado={product.estado} />
        </div>
        <div className="absolute bottom-2 left-2 text-white drop-shadow">
          <p className="text-[11px] uppercase tracking-wide">{productOperation(product)}</p>
          <p className="text-lg font-bold tabular-nums">{formatPrice(product.price, product.currency)}</p>
        </div>
        <span className="absolute bottom-2 right-2 rounded bg-background px-1.5 py-0.5 text-[10px] font-medium">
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
              onClick={(event) => { event.stopPropagation(); setActive(index); }}
              className="h-8 w-8 shrink-0 overflow-hidden rounded-sm border"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- misma razón que la imagen principal. */}
               <img src={lighterImage(image.fichaUrl ?? image.url, "thumb")} alt="" loading="lazy" className="h-full w-full object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** El precio en la moneda de su ficha; los resúmenes son en pesos y dejan fuera lo demás. */
function formatPrice(amount: number, currency?: string | null): string {
  return formatMoneyCents(amount, currency ?? "MXN") ?? "";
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
  return charValue(product, ["código", "codigo", "code"]) ?? inventoryCodeFromId(product.id);
}

function productOperation(product: Product): string {
  return charValue(product, ["operación", "operacion", "operation"]) ?? "Venta";
}

function productLocation(product: Product): string {
  return charValue(product, ["ubicación", "ubicacion", "location", "ciudad"]) ?? "Sin ubicación";
}

function productAdvisor(product: Product, members: CrmMember[] = []): string {
  const member = members.find((candidate) => candidate.userId === product.assignedUserId);
  if (member) return member.name || member.email;
  return product.assignedUserId ? charValue(product, ["asesor", "advisor", "agente"]) ?? "Asesor asignado" : "Todos los asesores";
}

function productSubtipo(product: Product): string {
  return charValue(product, ["subtipo", "tipo de propiedad"]) ?? "Sin tipo";
}

function productFinanciamiento(product: Product): string {
  return charValue(product, ["financiamiento", "financing"]) ?? "";
}

function inventoryStatusStyle(estado: string): { color: string; backgroundColor: string; borderColor: string } {
  const value = estado.toLowerCase();
  if (["disponible", "activo"].includes(value)) {
    return { color: "#166534", backgroundColor: "#dcfce7", borderColor: "#86efac" };
  }
  if (["reservado", "pendiente", "en proceso"].includes(value)) {
    return { color: "#92400e", backgroundColor: "#fef3c7", borderColor: "#fcd34d" };
  }
  if (["vendido", "rentado"].includes(value)) {
    return { color: "#1e40af", backgroundColor: "#dbeafe", borderColor: "#93c5fd" };
  }
  if (value === "borrador") {
    return { color: "#475569", backgroundColor: "#f1f5f9", borderColor: "#cbd5e1" };
  }
  if (["agotado", "pausado", "retirado", "cancelado", "perdido", "inactivo", "rechazado"].includes(value)) {
    return { color: "#991b1b", backgroundColor: "#fee2e2", borderColor: "#fca5a5" };
  }
  return { color: "#475569", backgroundColor: "#f1f5f9", borderColor: "#cbd5e1" };
}

function statusLabel(estado: string): string {
  if (!estado) return "Sin estado";
  if (estado.toLowerCase() === "reservado") return "Apartado";
  return estado.charAt(0).toUpperCase() + estado.slice(1);
}

/** Estado del inventario: punto de color y etiqueta legible, no un botón sin forma. */
function InventoryStatusPill({ estado, className }: { estado: string; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold leading-none shadow-sm",
        className
      )}
      style={inventoryStatusStyle(estado)}
    >
      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-current" aria-hidden />
      {statusLabel(estado)}
    </span>
  );
}

/** El mismo pill, pero con un `<select>` invisible encima para cambiar el estado. */
function InventoryStatusSelect({
  product,
  onChange,
}: {
  product: Product;
  onChange: (estado: (typeof INVENTARIO_ESTADOS)[number]) => void;
}) {
  return (
    <label
      className="relative inline-flex cursor-pointer items-center rounded-full outline-none focus-within:ring-2 focus-within:ring-brand-soft"
      title="Cambiar estado"
    >
      <InventoryStatusPill estado={product.estado} className="pr-6" />
      <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 opacity-60" aria-hidden />
      <select
        aria-label={`Cambiar estado de ${product.name}`}
        title="Cambiar estado"
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        value={product.estado}
        onChange={(event) => onChange(event.target.value as (typeof INVENTARIO_ESTADOS)[number])}
      >
        {product.tipo === "inmueble" && !["disponible", "reservado", "vendido"].includes(product.estado) && <option value={product.estado} disabled>{statusLabel(product.estado)}</option>}
        {(product.tipo === "inmueble" ? ["disponible", "reservado", "vendido"] : INVENTARIO_ESTADOS).map((estado) => <option key={estado} value={estado}>{estado === "disponible" ? "Venta" : statusLabel(estado)}</option>)}
      </select>
    </label>
  );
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
  propietario: "",
  tipo: "inmueble" as (typeof INVENTARIO_TIPOS)[number],
  estado: "disponible" as (typeof INVENTARIO_ESTADOS)[number],
  code: "",
  categoria: "",
  operacion: "Venta",
  subtipo: "",
  financiamiento: "",
  ubicacion: "",
  pais: "",
  estadoUbicacion: "",
  municipio: "",
  ciudad: "",
  colonia: "",
  calle: "",
  numeroExterior: "",
  numeroInterior: "",
  codigoPostal: "",
  latitud: "",
  longitud: "",
  googleMapsUrl: "",
  recamaras: "",
  banos: "",
  autos: "",
  niveles: "",
  superficie: "",
  terreno: "",
  construccion: "",
  amenidades: "",
  observacionesInternas: "",
  descripcion: "",
  precio: "",
  moneda: "MXN",
  asesor: "",
  asesorId: "",
  supplierId: "",
  websiteUrl: "",
  shortDescription: "",
  caracteristicas: "",
  stock: "",
  comision: "0",
};

function emptyFormForMode(mode: InventoryMode): FormState {
  return { ...EMPTY_FORM, tipo: mode === "productos" ? "producto" : "inmueble" };
}

type FormState = typeof EMPTY_FORM;
type FormStep = "esencial" | "detalles" | "multimedia" | "publicacion";
const FORM_STEPS: Array<{ id: FormStep; label: string; icon: LucideIcon }> = [
  { id: "esencial", label: "General", icon: House },
  { id: "detalles", label: "Características", icon: SlidersHorizontal },
  { id: "multimedia", label: "Fotos", icon: Images },
  { id: "publicacion", label: "Publicación", icon: Send },
];

const ADD_OPTIONS: RegisterOption<"manual" | "link">[] = [
  { id: "manual", icon: PencilLine, label: "Llenar a mano", description: "Escribes los datos y eliges las fotos." },
  { id: "link", icon: Globe, label: "Desde un link", description: "Se llena con los datos y las fotos de un anuncio." },
];

/** Datos que se le piden al anuncio; lo que no traiga se avisa para capturarlo. */
const LINK_FIELDS: Array<[keyof FormState, string]> = [
  ["operacion", "operación"], ["subtipo", "tipo de propiedad"], ["precio", "precio"], ["moneda", "moneda"],
  ["ciudad", "ciudad"], ["colonia", "colonia"], ["recamaras", "recámaras"], ["banos", "baños"], ["autos", "autos"],
  ["terreno", "terreno"], ["construccion", "construcción"], ["descripcion", "descripción"],
];
const PRODUCT_LINK_FIELDS = new Set<keyof FormState>(["precio", "moneda", "descripcion"]);

type LinkReview = { source: string; missing: string[]; photos: number };

function formFromListing(listing: LinkListing, mode: InventoryMode): FormState {
  const { precio, name, descripcion, amenidades, ...rest } = listing.fields;
  const base = emptyFormForMode(mode);
  const tipo = mode === "ambos" ? listing.tipo ?? base.tipo : base.tipo;
  const form: FormState = {
    ...base,
    ...rest,
    tipo,
    name: shortenText(name ?? "", PDF_TEXT_LIMITS.productName),
    descripcion: shortenText(descripcion ?? "", PDF_TEXT_LIMITS.productDescription),
    amenidades: shortenText(amenidades ?? "", PDF_TEXT_LIMITS.productAmenities),
    precio: formatAmountInput(precio ?? ""),
  };
  return { ...form, ubicacion: [form.colonia || form.calle, form.ciudad].filter(Boolean).join(", ") };
}

function SectionTitle({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return <h4 className="form-dialog-section-title flex items-center gap-2"><Icon className="h-5 w-5 shrink-0" strokeWidth={1.8} aria-hidden />{children}</h4>;
}

/** Secciones del formulario en una sola fila que se desliza; la activa siempre queda a la vista. */
function FormSections({ current, onPick }: { current: FormStep; onPick: (step: FormStep) => void }) {
  const active = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const row = active.current?.parentElement;
    if (row && active.current) row.scrollTo({ left: active.current.offsetLeft - (row.clientWidth - active.current.offsetWidth) / 2, behavior: "smooth" });
  }, [current]);
  return (
    <nav aria-label="Secciones del formulario" className="form-dialog-pills">
      {FORM_STEPS.map(({ id, label, icon: Icon }) => (
        <button key={id} ref={id === current ? active : undefined} type="button" aria-current={id === current ? "step" : undefined} onClick={() => onPick(id)} className="form-dialog-pill">
          <Icon className="h-4 w-4 shrink-0" strokeWidth={1.8} aria-hidden />
          {label}
        </button>
      ))}
    </nav>
  );
}

const PROPERTY_SUBTIPOS = [
  "Casa",
  "Departamento",
  "Bodega",
  "Terreno",
  "Nave industrial",
  "Local comercial",
  "Oficina",
  "Hectáreas",
];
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
  return Object.entries(value)
    .filter(([key]) => !/(propietario|owner|dueño|dueno)/i.test(key))
    .map(([key, item]) => `${key}: ${item}`)
    .join("\n");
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
  propietario: "Propietario",
  tipo: null,
  estado: null,
  code: "Código",
  categoria: "Categoría",
  operacion: "Operación",
  subtipo: "Subtipo",
  financiamiento: "Financiamiento",
  ubicacion: "Ubicación",
  pais: "País",
  estadoUbicacion: "Estado",
  municipio: "Municipio",
  ciudad: "Ciudad",
  colonia: "Colonia",
  calle: "Calle",
  numeroExterior: "Número exterior",
  numeroInterior: "Número interior",
  codigoPostal: "Código postal",
  latitud: "Latitud",
  longitud: "Longitud",
  googleMapsUrl: "_enlaceGoogleMaps",
  recamaras: "Recámaras",
  banos: "Baños",
  autos: "Autos",
  niveles: "Niveles",
  superficie: "Superficie",
  terreno: "Superficie de terreno",
  construccion: "Superficie de construcción",
  amenidades: "Amenidades",
  observacionesInternas: "Observaciones internas",
  descripcion: null,
  precio: null,
  moneda: "Moneda",
  asesor: "Asesor",
  asesorId: null,
  supplierId: null,
  websiteUrl: null,
  shortDescription: null,
  caracteristicas: null,
  stock: null,
  comision: null,
};

function formFromProduct(product: Product, members: CrmMember[] = []): FormState {
  const get = (...keys: string[]) => charValue(product, keys) ?? "";
  return {
    name: product.name,
    propietario: get("propietario", "dueño", "dueno", "owner"),
    tipo: product.tipo ?? "producto",
    estado: product.estado ?? "disponible",
    code: get("código", "codigo", "code") || inventoryCodeFromId(product.id),
    categoria: get("categoría", "categoria", "category"),
    operacion: get("operación", "operacion", "operation") || "Venta",
    subtipo: get("subtipo", "tipo de propiedad", "property type"),
    financiamiento: get("financiamiento", "financiamiento", "financing"),
    ubicacion: get("ubicación", "ubicacion", "location") || [get("colonia"), get("ciudad")].filter(Boolean).join(", "),
    pais: get("país", "pais", "country"),
    estadoUbicacion: get("estado", "state"),
    municipio: get("municipio", "municipality"),
    ciudad: get("ciudad", "city", "town"),
    colonia: get("colonia", "fraccionamiento", "suburb", "neighbourhood"),
    calle: get("calle", "road", "street"),
    numeroExterior: get("número exterior", "numero exterior", "house_number"),
    numeroInterior: get("número interior", "numero interior"),
    codigoPostal: get("código postal", "codigo postal", "postcode"),
    latitud: get("latitud", "latitude", "lat"),
    longitud: get("longitud", "longitude", "lon", "lng"),
    googleMapsUrl: get("_enlacegooglemaps", "enlace google maps", "google maps", "url maps"),
    recamaras: get("recámaras", "recamaras", "recs"),
    banos: get("baños", "banos"),
    autos: get("autos", "estacionamiento"),
    niveles: get("niveles", "plantas"),
    superficie: get("m²", "m2", "superficie"),
    terreno: get("superficie de terreno", "terreno", "m² de terreno"),
    construccion: get("superficie de construcción", "superficie construccion", "construcción", "construccion"),
    amenidades: get("amenidades", "amenities"),
    observacionesInternas: get("observaciones internas", "notas internas"),
    descripcion: product.description ?? "",
    precio: formatAmountInput((product.price / 100).toFixed(2)),
    moneda: get("moneda", "currency") || product.currency || "MXN",
    asesor: productAdvisorDefault(product, members),
    asesorId: product.assignedUserId ?? "",
    supplierId: product.supplierId ?? "",
    websiteUrl: product.websiteUrl ?? "",
    shortDescription: product.shortDescription ?? "",
    caracteristicas: caracteristicasText(product.caracteristicas ?? null),
    stock: product.stock === null ? "" : String(product.stock),
    comision: ((product.commissionRateBps ?? 0) / 100).toFixed(2),
  };
}

function productAdvisorDefault(product: Product, members: CrmMember[] = []): string {
  const member = members.find((candidate) => candidate.userId === product.assignedUserId);
  return member?.name || member?.email || charValue(product, ["asesor", "advisor", "agente"]) || "Todos los asesores";
}

function characteristicsFromForm(form: FormState): Record<string, string> {
  const base = withCombinedBathrooms(parseCaracteristicas(form.caracteristicas) ?? {});
  for (const key of Object.keys(base)) {
    if (/(propietario|owner|dueño|dueno)/i.test(key) || key.trim().toLowerCase() === "_enlacegooglemaps") delete base[key];
    if (/^(asesorid|supplierid|rd[a-z0-9]{10,})$/i.test(key.trim())) delete base[key];
  }
  if (form.tipo === "producto") {
    const productFormKeys = new Set([
      "propietario", "dueño", "dueno", "owner", "_enlacegooglemaps",
      "operación", "operacion", "subtipo", "tipo de propiedad", "financiamiento",
      "ubicación", "ubicacion", "location", "ciudad", "calle", "colonia",
      "país", "pais", "country", "estado", "state", "municipio", "municipality",
      "fraccionamiento", "suburb", "neighbourhood", "número exterior", "numero exterior", "house_number",
      "número interior", "numero interior", "código postal", "codigo postal", "postcode",
      "latitud", "latitude", "lat", "longitud", "longitude", "lon", "lng",
      "recámaras", "recamaras", "recs", "baños", "banos", "autos",
      "estacionamiento", "m²", "m2", "superficie", "medios baños", "medio baño", "niveles", "plantas",
      "superficie de terreno", "terreno", "superficie de construcción", "construcción", "construccion", "amenidades", "amenities",
      "observaciones internas", "notas internas", "asesor", "asesorid", "advisor", "agente",
      "categoría", "categoria", "category",
    ]);
    for (const key of Object.keys(base)) {
      if (productFormKeys.has(key.trim().toLowerCase())) delete base[key];
    }
  }
  for (const [key, value] of Object.entries(form)) {
    if (form.tipo === "producto" && ["propietario", "operacion", "subtipo", "financiamiento", "ubicacion", "pais", "estadoUbicacion", "municipio", "ciudad", "colonia", "calle", "numeroExterior", "numeroInterior", "codigoPostal", "latitud", "longitud", "googleMapsUrl", "recamaras", "banos", "autos", "niveles", "superficie", "terreno", "construccion", "amenidades", "observacionesInternas", "asesor", "asesorId"].includes(key)) continue;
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
/** Accepts common decimal/grouping separators and normalizes to cents. */
function parseAmountInput(value: string): number {
  const cleaned = value.replace(/[^\d.,]/g, "");
  if (!cleaned) return 0;
  const comma = cleaned.lastIndexOf(",");
  const dot = cleaned.lastIndexOf(".");
  let normalized = cleaned;
  if (comma >= 0 && dot >= 0) {
    const decimalIndex = Math.max(comma, dot);
    normalized = `${cleaned.slice(0, decimalIndex).replace(/[.,]/g, "")}.${cleaned.slice(decimalIndex + 1).replace(/[.,]/g, "")}`;
  } else if (comma >= 0 || dot >= 0) {
    const separator = comma >= 0 ? "," : ".";
    const pieces = cleaned.split(separator);
    const fraction = pieces.at(-1) ?? "";
    const onlySeparator = pieces.length === 2;
    const decimal = onlySeparator && fraction.length > 0 && fraction.length <= 2;
    normalized = decimal
      ? `${pieces[0]}.${fraction}`
      : pieces.join("");
  }
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount >= 0 ? amount : 0;
}

function formatAmountInput(value: string): string {
  const amount = parseAmountInput(value);
  return amount === 0 ? "" : new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount);
}

function priceCentsOf(value: string): number {
  const amount = parseAmountInput(value);
  return amount > 0 ? Math.round(amount * 100) : 0;
}

function commissionRateBpsOf(value: string): number {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? Math.min(10_000, Math.round(n * 100)) : 0;
}

function commissionCentsOf(product: Product): number {
  return product.commissionAmountCents ?? Math.round(product.price * (product.commissionRateBps ?? 0) / 10_000);
}

export function CatalogClient({
  compact = false,
  onClose,
  inventoryMode = "ambos",
  role = "member",
  landing,
  photos = false,
  mine = null,
  maxPhotos = 8,
}: {
  /** Tope de fotos por ficha que aplica el servidor. */
  maxPhotos?: number;
  photos?: boolean;
  mine?: MyLanding | null;
  compact?: boolean;
  onClose?: () => void;
  inventoryMode?: InventoryMode;
  role?: string;
  /** Página pública del inventario; sin ella no hay botón de compartir. */
  landing?: InventoryLanding;
}) {
  const isAdmin = role === "owner" || role === "admin";
  const mode = compact ? "productos" : inventoryMode;
  const showProperties = mode !== "productos";
  const [products, setProducts, known] = useRemembered<Product[]>("inventario", []);
  const [listFailed, setListFailed] = useState(false);
  const [listFailureDetail, setListFailureDetail] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [showImport, setShowImport] = useState(false);
  /** Antes del formulario se elige cómo agregar: a mano o desde un link. */
  const [adding, setAdding] = useState<"elegir" | "link" | null>(null);
  const [linkReview, setLinkReview] = useState<LinkReview | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>(() => emptyFormForMode(mode));
  const [pendingImages, setPendingImages] = useState<File[]>([]);
  const [formStep, setFormStep] = useState<FormStep>("esencial");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");
  const [sendingProduct, setSendingProduct] = useState<Product | null>(null);
  const [query, setQuery] = useState("");
  const operacion = "todas";
  const tipoFilter = "todos";
  const subtipoFilter = "todos";
  const financiamientoFilter = "todos";
  const ubicacion = "";
  const precioMin = "";
  const precioMax = "";
  const estatus = "todos";
  const asesor = "todos";
  const [members, setMembers] = useState<CrmMember[]>([]);
  const locationValue: PropertyLocation = {
    pais: form.pais, estado: form.estadoUbicacion, municipio: form.municipio,
    ciudad: form.ciudad, colonia: form.colonia, calle: form.calle,
    numeroExterior: form.numeroExterior, numeroInterior: form.numeroInterior,
    codigoPostal: form.codigoPostal, latitud: form.latitud, longitud: form.longitud,
    googleMapsUrl: form.googleMapsUrl,
  };
  function applyLocation(next: PropertyLocation) {
    setForm((current) => ({
      ...current,
      pais: next.pais,
      estadoUbicacion: next.estado,
      municipio: next.municipio,
      ciudad: next.ciudad,
      colonia: next.colonia,
      calle: next.calle,
      numeroExterior: next.numeroExterior,
      numeroInterior: next.numeroInterior,
    codigoPostal: next.codigoPostal,
    latitud: next.latitud,
    longitud: next.longitud,
    googleMapsUrl: next.googleMapsUrl,
      ubicacion: [next.colonia || next.calle, next.ciudad].filter(Boolean).join(", "),
    }));
  }

  useEffect(() => {
    if (editingId || form.tipo !== "inmueble") return;
    const propertyType = form.subtipo.trim();
    const operation = form.operacion.trim();
    const primary = form.colonia || form.ubicacion.split(",")[0] || "";
    const location = [primary.trim(), form.ciudad].filter(Boolean);
    if (!propertyType || !operation || location.length === 0) return;
    const generated = shortenText(
      `${propertyType.toLocaleUpperCase("es-MX")} EN ${operation.toLocaleUpperCase("es-MX")} | ${location.map((part) => part.toLocaleUpperCase("es-MX")).join(", ")}`,
      PDF_TEXT_LIMITS.productName
    );
    setForm((current) => current.name === generated ? current : { ...current, name: generated });
  }, [editingId, form.tipo, form.subtipo, form.operacion, form.ubicacion, form.colonia, form.ciudad]);
  const [pickedView, setView] = useState<"tarjetas" | "tabla" | "resumen">("tarjetas");
  // En el teléfono no hay selector: siempre tarjetas, aunque se gire desde una ventana ancha.
  const view = useIsPhone() ? "tarjetas" : pickedView;
  const [prospectos, setProspectos] = useState(0);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState("");
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [flyerProduct, setFlyerProduct] = useState<Product | null>(null);
  const [inspectorError, setInspectorError] = useState("");
  const [statusError, setStatusError] = useState("");

  const refetch = useCallback(async () => {
    const res = await fetch("/api/catalog?limit=500").catch(() => null);
    if (!res?.ok) {
      setListFailed(true);
      setListFailureDetail(await clientApiFailure(res, "/api/catalog"));
      return;
    }
    const data = (await res.json()) as { products: Product[] };
    setProducts(data.products);
    setListFailed(false);
    setListFailureDetail("");
  }, [setProducts]);

  useEffect(() => { void refetch(); }, [refetch]);

  // Un solo origen para "asesor": los miembros del equipo. Los nombres que ya
  // estaban en fichas antiguas se conservan como opciones adicionales.
  useEffect(() => {
    let alive = true;
    fetch("/api/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => { if (alive) setMembers(data?.members ?? []); })
      .catch(() => null);
    return () => { alive = false; };
  }, []);

  useEffect(() => {
    const initialQuery = new URLSearchParams(window.location.search).get("q");
    if (initialQuery) setQuery(initialQuery);
  }, []);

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
    setForm(emptyFormForMode(mode));
    setPendingImages([]);
    setLinkReview(null);
    setFormStep("esencial");
    setFormError("");
  }

  /**
   * Cerrar a medio guardar dejaba abrir otra ficha: si después fallaba una foto,
   * el formulario quedaba apuntando a la primera con los textos de la segunda.
   */
  function dismissNew() {
    if (!saving) closeNew();
  }

  function editProduct(product: Product) {
    setSelectedProduct(null);
    setEditingId(product.id);
    setForm(formFromProduct(product, members));
    setPendingImages([]);
    setLinkReview(null);
    setFormStep("esencial");
    setFormError("");
    setShowNew(true);
  }

  /** null = subida; si no, el motivo (vacío cuando el servidor no lo dio). */
  async function uploadPendingImage(productId: string, file: File): Promise<string | null> {
    try {
      const imageForm = new FormData();
      imageForm.set("file", file);
      imageForm.set("ficha", await createFichaVariant(file));
      const response = await fetch(`/api/catalog/${productId}/images`, { method: "POST", body: imageForm });
      if (response.ok) return null;
      const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      return data?.error?.message ?? "";
    } catch {
      return "Revisa tu conexión y el formato de la foto.";
    }
  }

  async function saveProduct(draft = false) {
    const precio = parseAmountInput(form.precio);
    if (!draft && !form.name.trim()) {
      setFormError("Escribe el título del anuncio para guardar la ficha.");
      setFormStep("esencial");
      return;
    }
    if (!draft && (!form.precio.trim() || !Number.isFinite(precio) || precio < 0)) {
      setFormError("Captura un precio válido para guardar la ficha.");
      setFormStep("esencial");
      return;
    }
    const estado = draft ? "borrador" as const : form.estado;
    setSaving(true);
    setFormError("");
    const characteristics = characteristicsFromForm(form);
    try {
      const response = await fetch(editingId ? `/api/catalog/${editingId}` : "/api/catalog", {
        method: editingId ? "PATCH" : "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim() || `Borrador ${new Date().toLocaleDateString("es-MX")}`,
          tipo: form.tipo,
          estado,
          ...(isAdmin ? { available: !["vendido", "rentado", "retirado", "borrador"].includes(estado) } : {}),
          description: form.descripcion.trim() || null,
          caracteristicas: Object.keys(characteristics).length > 0 ? characteristics : null,
          price: Number.isFinite(precio) && precio >= 0 ? Math.round(precio * 100) : 0,
          currency: form.moneda,
          shortDescription: form.shortDescription || null,
          stock: stockPayload(form.stock),
          supplierId: form.supplierId || null,
          // Un asesor no elige responsable: el servidor deja la ficha a su nombre.
          ...(isAdmin ? { assignedUserId: form.asesorId || null } : {}),
          ...(isAdmin ? { commissionRateBps: form.tipo === "inmueble" ? commissionRateBpsOf(form.comision) : 0 } : {}),
        }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setFormError(data?.error?.message ?? "No se pudo guardar el producto.");
        return;
      }
      const result = await response.json().catch(() => null) as { product?: { id?: string } } | null;
      const productId = editingId ?? result?.product?.id;
      if (!productId) {
        setFormError("La ficha se guardó, pero no se recibió su identificador.");
        return;
      }
      if (pendingImages.length > 0) {
        for (const [index, file] of pendingImages.entries()) {
          const failure = await uploadPendingImage(productId, file);
          if (failure !== null) {
            setEditingId(productId);
            // Las que faltan se conservan: al volver a guardar se reintentan.
            setPendingImages(pendingImages.slice(index));
            setFormStep("multimedia");
            await refetch();
            setFormError(`La ficha se guardó, pero «${file.name}» no se pudo subir. ${failure}`.trim());
            return;
          }
        }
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
    setSelectedProduct(null);
    const res = await fetch(`/api/catalog/${id}`, { method: "DELETE" }).catch(() => null);
    if (!res?.ok) {
      const data = (await res?.json().catch(() => null)) as { error?: { message?: string } } | null;
      void showProblem("No se eliminó", data?.error?.message ?? "Revisa tu conexión e inténtalo de nuevo.");
    }
    void refetch();
  }

  async function cambiarEstado(product: Product, estado: (typeof INVENTARIO_ESTADOS)[number]) {
    setInspectorError("");
    setStatusError("");
    const archivado = ["vendido", "rentado", "retirado", "borrador"].includes(estado);
    setProducts((current) => current.map((item) =>
      item.id === product.id ? { ...item, estado, available: !archivado } : item
    ));
    const res = await fetch(`/api/catalog/${product.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      // El servidor decide la disponibilidad a partir del estatus.
      body: JSON.stringify({ estado }),
    }).catch(() => null);
    if (!res?.ok) {
      const data = await res?.json().catch(() => null) as { error?: { message?: string } } | null;
      const message = data?.error?.message ?? "No se pudo cambiar el estatus. Intenta de nuevo.";
      setInspectorError(message);
      setStatusError(`«${product.name}»: ${message}`);
      setSelectedProduct((current) => current?.id === product.id ? { ...current, estado: product.estado, available: product.available } : current);
    }
    await refetch();
  }

  async function cambiarAsesor(product: Product, assignedUserId: string | null) {
    setInspectorError("");
    const res = await fetch(`/api/catalog/${product.id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ assignedUserId }),
    }).catch(() => null);
    if (!res?.ok) {
      setInspectorError("No se pudo cambiar el asesor asignado. Intenta de nuevo.");
      return;
    }
    setSelectedProduct((current) => current?.id === product.id ? { ...current, assignedUserId } : current);
    await refetch();
  }

  /** Un dato corregido en la ficha. Si mientras tanto se abrió otra, esa no se toca. */
  async function guardarDato(product: Product, patch: Record<string, unknown>) {
    await patchRecord(`/api/catalog/${product.id}`, patch);
    setSelectedProduct((current) => current?.id === product.id ? {
      ...current,
      ...patch,
      ...("price" in patch || "commissionRateBps" in patch ? { commissionAmountCents: null } : {}),
    } : current);
    await refetch();
  }

  function selectProduct(product: Product) {
    setInspectorError("");
    setSelectedProduct(product);
  }

  async function descargarFicha(product: Product) {
    setDownloadingId(product.id);
    setDownloadError("");
    try {
      const res = await fetch(`/api/catalog/${product.id}/ficha`, { cache: "no-store" });
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok || !contentType.includes("application/pdf")) {
        const data = await res.json().catch(() => null) as { error?: { message?: string } } | null;
        throw new Error(data?.error?.message ?? "El servidor no devolvió la ficha en PDF.");
      }
      const href = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.href = href;
      link.download = `ficha-${productCode(product).replace(/[^a-zA-Z0-9_-]+/g, "-")}.pdf`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(href), 60000);
    } catch (error) {
      setDownloadError(`No se pudo descargar «${product.name}»: ${error instanceof Error ? error.message : "intenta de nuevo."}`);
    } finally {
      setDownloadingId(null);
    }
  }

  const scopedProducts = products.filter((product) =>
    mode === "productos" ? product.tipo === "producto" : mode === "propiedades" ? product.tipo === "inmueble" : true
  );
  const filtered = scopedProducts.filter((product) => {
    const searchableText = [
      product.name,
      product.description,
      product.shortDescription,
      productCode(product),
      productLocation(product),
      productSubtipo(product),
      productOperation(product),
      productFinanciamiento(product),
      productAdvisor(product, members),
      statusLabel(product.estado),
      product.currency,
      String(Math.round(product.price / 100)),
      ...Object.values(product.caracteristicas ?? {}),
    ];
    if (!matchesAllTerms(query, { text: searchableText })) return false;
    const propertyFiltersActive = showProperties && (operacion !== "todas" || subtipoFilter !== "todos" || financiamientoFilter !== "todos" || ubicacion.trim().length > 0);
    if (mode === "ambos" && tipoFilter !== "todos" && product.tipo !== tipoFilter) return false;
    if (product.tipo === "inmueble") {
      if (operacion !== "todas" && productOperation(product).toLowerCase() !== operacion) return false;
      if (subtipoFilter !== "todos" && productSubtipo(product) !== subtipoFilter) return false;
      if (financiamientoFilter !== "todos" && productFinanciamiento(product) !== financiamientoFilter) return false;
      if (ubicacion.trim() && !productLocation(product).toLowerCase().includes(ubicacion.trim().toLowerCase())) return false;
    } else if (propertyFiltersActive) {
      return false;
    }
    if (estatus !== "todos" && product.estado !== estatus) return false;
    if (showProperties && asesor !== "todos" && productAdvisor(product, members) !== asesor) return false;
    const min = precioMin ? Number(precioMin) * 100 : null;
    const max = precioMax ? Number(precioMax) * 100 : null;
    if (min !== null && product.price < min) return false;
    if (max !== null && product.price > max) return false;
    return true;
  });
  const cards = useProgressive(filtered, 24);

  const propertyProducts = scopedProducts.filter((product) => product.tipo === "inmueble");
  const productProducts = scopedProducts.filter((product) => product.tipo === "producto");
  const activas = propertyProducts.filter((product) => product.estado === "disponible").length;
  const enCierre = propertyProducts.filter((product) =>
    ["reservado", "vendido", "rentado"].includes(product.estado)
  ).length;
  /** Los resúmenes son en pesos: una propiedad en dólares no se suma como si fueran pesos. */
  const inPesos = (product: Product) => (product.currency ?? "MXN") === "MXN";
  const valorPortafolio = propertyProducts
    .filter((product) => inPesos(product) && ["disponible", "reservado"].includes(product.estado))
    .reduce((total, product) => total + product.price, 0);
  const ventas = propertyProducts.filter((product) => inPesos(product) && productOperation(product).toLowerCase() === "venta");
  const ticketPromedio = ventas.length
    ? Math.round(ventas.reduce((total, product) => total + product.price, 0) / ventas.length)
    : 0;
  const comisiones = propertyProducts
    .filter((product) => inPesos(product) && ["disponible", "reservado"].includes(product.estado))
    .reduce((total, product) => total + commissionCentsOf(product), 0);
  const productsAvailable = productProducts.filter((product) => product.estado === "disponible").length;
  const productMargins = productProducts
    .filter((product) => product.costSummary)
    .map((product) => marginOf(product.price, product.costSummary!.totalCostCents).marginPct)
    .filter((value): value is number => value !== null);
  const averageProductMargin = productMargins.length
    ? Math.round(productMargins.reduce((sum, value) => sum + value, 0) / productMargins.length)
    : null;
  const configuredRecipes = productProducts.filter((product) => product.costSummary).length;

  function startNew() {
    setAdding("elegir");
  }

  function startManual() {
    setAdding(null);
    setEditingId(null);
    setForm(emptyFormForMode(mode));
    setPendingImages([]);
    setLinkReview(null);
    setFormStep("esencial");
    setFormError("");
    setShowNew(true);
  }
  // El acceso rápido hace lo mismo que el botón de agregar.
  useOpenParam("agregar", startNew, !compact);

  function startFromListing(listing: LinkListing, photos: File[]) {
    startManual();
    const next = formFromListing(listing, mode);
    setForm(next);
    setPendingImages(photos);
    const missing = LINK_FIELDS.filter(([key]) => !listing.fields[key as keyof LinkListing["fields"]] && (next.tipo === "inmueble" || PRODUCT_LINK_FIELDS.has(key)));
    setLinkReview({ source: listing.source, missing: missing.map(([, label]) => label), photos: photos.length });
  }

  const addLabel = mode === "productos" ? "Agregar producto" : "Agregar propiedad";

  return (
    <div className={`flex h-full flex-col ${compact ? "min-h-[70dvh]" : ""}`}>
      <PageHeader
        module="Comercial · Inventario"
        phoneExtras={!compact}
        title={compact ? "Inventario" : mode === "productos" ? "Inventario de productos" : mode === "propiedades" ? "Inventario de propiedades" : "Inventario"}
        description={
          compact
            ? undefined
            : mode === "productos"
              ? "Productos, existencias y retorno de inversión en un solo lugar."
              : mode === "propiedades"
                ? "Propiedades, ubicación, operación y características inmobiliarias."
                : "Administra productos y propiedades desde un inventario integrado."
        }
        actions={
          <>
            {!compact && (
              <Link href="/settings/inventory" className="max-md:hidden inline-flex h-8 items-center justify-center rounded-lg border border-border-strong bg-transparent px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground">
                Configurar inventario
              </Link>
            )}
            {!compact && (
              <div className="flex items-center gap-0.5 rounded-lg border p-0.5 max-md:hidden" role="group" aria-label="Vista del inventario">
                <Button size="sm" aria-pressed={view === "tarjetas"} variant={view === "tarjetas" ? "secondary" : "ghost"} onClick={() => setView("tarjetas")}>
                  Tarjetas
                </Button>
                <Button size="sm" aria-pressed={view === "tabla"} variant={view === "tabla" ? "secondary" : "ghost"} onClick={() => setView("tabla")}>
                  Tabla
                </Button>
              </div>
            )}
            {!compact && photos && (
              <Link href="/fotos" className="max-md:h-11 max-md:flex-auto max-md:px-1.5 inline-flex h-8 items-center justify-center rounded-lg border border-border-strong bg-transparent px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground">
                Limpiar fotos
              </Link>
            )}
            {!compact && landing && <ShareInventory landing={landing} mine={mine} canManage={isAdmin} properties={showProperties} />}
            <Button size="sm" variant="outline" className={compact ? undefined : "max-md:hidden"} onClick={() => { window.location.href = "/api/catalog/export"; }}>
              <Download className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
              {compact ? "Exportar" : "Ficha resumen"}
            </Button>
            {!compact && (
              <Button size="sm" variant="outline" className="max-md:h-11 max-md:flex-auto max-md:px-1.5" onClick={() => setShowImport(true)}>
                <Upload className="mr-1.5 h-4 w-4" strokeWidth={1.8} />
                Importar
              </Button>
            )}
            <AddButton onClick={startNew}>{addLabel}</AddButton>
            {onClose && <Button size="sm" variant="ghost" onClick={onClose}>Cerrar</Button>}
          </>
        }
      >
        {!compact && showProperties && (
          <div data-phone-extra className="mt-3 flex flex-wrap gap-2">
            <Badge variant="success">{activas} Activas</Badge>
            <Badge variant="secondary">{enCierre} En cierre</Badge>
          </div>
        )}
      </PageHeader>

      <div className="flex-1 overflow-y-auto p-4 sm:p-6">
        {!compact && (
          <>
            <div data-phone-extra>
            {mode === "productos" ? (
              <CollapsibleSection title="Resumen del inventario de productos" storageKey="lumark.catalog.summary.products" className="mb-4">
                <div data-inventario-kpis className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Productos disponibles</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{productsAvailable}</p><p className="text-[11px] text-muted-foreground">Listos para cotizar</p></CardContent></Card>
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Productos en catálogo</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{productProducts.length}</p><p className="text-[11px] text-muted-foreground">{productsAvailable} disponibles para cotizar</p></CardContent></Card>
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Margen promedio</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums text-success-text">{averageProductMargin === null ? "—" : `${averageProductMargin}%`}</p><p className="text-[11px] text-muted-foreground">Según recetas de costo configuradas</p></CardContent></Card>
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Retorno calculable</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{configuredRecipes}/{productProducts.length}</p><p className="text-[11px] text-muted-foreground">Productos con costos configurados</p></CardContent></Card>
                </div>
              </CollapsibleSection>
            ) : (
              <CollapsibleSection title="Resumen del inventario de propiedades" storageKey="lumark.catalog.summary.properties" className="mb-4">
                <div data-inventario-kpis className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Valor portafolio</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{formatPrice(valorPortafolio)}</p><p className="text-[11px] text-muted-foreground">Propiedades disponibles y en cierre</p></CardContent></Card>
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Ticket promedio venta</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{formatPrice(ticketPromedio)}</p><p className="text-[11px] text-muted-foreground">{ventas.length} operaciones de venta</p></CardContent></Card>
                  <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Prospectos activos</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{prospectos}</p><p className="text-[11px] text-muted-foreground">En el pipeline comercial</p></CardContent></Card>
                  {isAdmin && <Card><CardHeader className="pb-2"><CardTitle className="text-xs font-medium text-muted-foreground">Comisiones proyectadas</CardTitle></CardHeader><CardContent><p className="text-xl font-bold tabular-nums">{formatPrice(comisiones)}</p><p className="text-[11px] text-muted-foreground">Suma de la comisión configurada por propiedad</p></CardContent></Card>}
                </div>
              </CollapsibleSection>
            )}
            </div>

            {landing && isAdmin && showProperties && (
              <PropertySubmissions
                onChanged={() => void refetch()}
                onOpen={async (productId) => {
                  // Pudo llegar después de cargar la lista.
                  const known = products.find((item) => item.id === productId);
                  const res = known ? null : await fetch(`/api/catalog/${productId}`).catch(() => null);
                  const product = known ?? (res?.ok ? ((await res.json().catch(() => null)) as { product?: Product } | null)?.product : undefined);
                  if (product) setSelectedProduct(product);
                  if (!known) void refetch();
                }}
              />
            )}

            <ModuleSearch
              className="mb-4"
              value={query}
              onChange={setQuery}
              placeholder={
                mode === "productos"
                  ? "Buscar producto, código o características…"
                  : "Buscar título, LMK-…, ciudad, precio o estado…"
              }
              resultCount={filtered.length}
            />
          </>
        )}
        {statusError && (
          <p role="alert" className="mb-3 rounded-xl border border-danger-soft bg-danger-tint px-4 py-2 text-sm text-danger-text">
            {statusError}
          </p>
        )}
        {downloadError && (
          <p role="alert" className="mb-3 rounded-xl border border-danger-soft bg-danger-tint px-4 py-2 text-sm text-danger-text">
            {downloadError}
          </p>
        )}
        {listFailed && products.length === 0 ? (
          <LoadError
            message="No se pudo leer el inventario."
            detail={`${listFailureDetail || "La lista no llegó."} El detalle interno está en Ajustes → Diagnóstico.`}
            onRetry={() => void refetch()}
          />
        ) : !known ? <Loading kind="cards" label="Cargando inventario…" /> : scopedProducts.length === 0 ? (
          query.trim() ? (
            <EmptyState icon={Package} title={`Nada coincide con «${query.trim()}»`} action={<Button size="sm" variant="outline" onClick={() => setQuery("")}>Quitar búsqueda</Button>} />
          ) : (
            <EmptyState
              icon={Package}
              title={mode === "propiedades" ? "Sin propiedades" : "Sin productos"}
              description={mode === "propiedades"
                ? "Registra propiedades para comenzar a filtrar y gestionar tu cartera inmobiliaria."
                : "Agrega productos o servicios a tu inventario. El bot los usará para armar cotizaciones y responder disponibilidad."}
              action={<AddButton onClick={startNew}>{addLabel}</AddButton>}
            />
          )
        ) : view === "tabla" ? (
          <div data-inventario-tabla className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="kicker text-left">
                <tr>
                  <th className="px-3 py-2 font-medium">Código</th>
                  <th className="px-3 py-2 font-medium">Nombre</th>
                  {mode === "ambos" && <th className="px-3 py-2 font-medium">Tipo</th>}
                  <th className="px-3 py-2 font-medium">Estatus</th>
                  {showProperties && <th className="px-3 py-2 font-medium">Operación</th>}
                  {showProperties && <th className="px-3 py-2 font-medium">Ubicación</th>}
                  <th className="px-3 py-2 font-medium">Precio</th>
                   {showProperties && <th className="px-3 py-2 font-medium">Asesor</th>}
                    {showProperties && isAdmin && <th className="px-3 py-2 font-medium">Comisión</th>}
                   {mode === "productos" && <th className="px-3 py-2 font-medium">Existencias</th>}
                  <th className="px-3 py-2 font-medium">Ficha</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id} className="border-t">
                    <td className="px-3 py-2 font-mono text-xs">{productCode(p)}</td>
                    <td className="px-3 py-2">{p.name}</td>
                    {mode === "ambos" && <td className="px-3 py-2">{p.tipo === "inmueble" ? "Propiedad" : "Producto"}</td>}
                    <td className="px-3 py-2"><InventoryStatusSelect product={p} onChange={(estado) => void cambiarEstado(p, estado)} /></td>
                    {showProperties && <td className="px-3 py-2">{p.tipo === "inmueble" ? productOperation(p) : "—"}</td>}
                    {showProperties && <td className="px-3 py-2">{p.tipo === "inmueble" ? productLocation(p) : "—"}</td>}
                    <td className="px-3 py-2 tabular-nums">{formatPrice(p.price, p.currency)}</td>
                      {showProperties && <td className="px-3 py-2">{p.tipo === "inmueble" ? productAdvisor(p, members) : "—"}</td>}
                      {showProperties && isAdmin && <td className="px-3 py-2 text-right font-semibold tabular-nums text-success-text">{p.tipo === "inmueble" ? formatPrice(commissionCentsOf(p), p.currency) : "—"}</td>}
                    {mode === "productos" && <td className="px-3 py-2 tabular-nums">{p.stock ?? "Consultar"}</td>}
                    <td className="px-3 py-2">
                      <DownloadMenu onFicha={() => void descargarFicha(p)} onFlyer={() => setFlyerProduct(p)} disabled={downloadingId === p.id} />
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
              const total = rows.reduce((sum, p) => sum + ((p.currency ?? "MXN") === "MXN" ? p.price : 0), 0);
              return (
                <Card key={estado}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-xs font-medium text-muted-foreground">{estado}</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-xl font-bold tabular-nums">{rows.length}</p>
                    <p className="text-[11px] text-muted-foreground">{formatPrice(total)}</p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {cards.visible.map((p) => (
              <li
                key={p.id}
                data-hold-menu
                role="button"
                tabIndex={0}
                aria-label={`Ver ficha de ${p.name}`}
                onClick={() => selectProduct(p)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    selectProduct(p);
                  }
                }}
                className="group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-card shadow-sm transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <div data-tilt><ProductGallery product={p} /></div>
                <div
                  data-inventario-tipo={p.tipo}
                  data-inventario-estado={p.estado}
                  className="flex flex-1 flex-col gap-2 p-3"
                >
                  <div className="flex flex-col gap-2">
                    <div className="min-w-0">
                      {p.tipo === "inmueble" && <p className="flex items-center gap-1 text-[11px] text-muted-foreground">
                        <MapPin className="h-3 w-3 shrink-0" aria-hidden />
                        <span className="truncate">{productLocation(p)}</span>
                      </p>}
                      <h3 className="mt-0.5 line-clamp-2 break-words text-base font-semibold leading-snug">{p.name}</h3>
                    </div>
                    <div className="flex flex-wrap items-center gap-1" onClick={(event) => event.stopPropagation()}>
                      <InventoryStatusSelect product={p} onChange={(estado) => void cambiarEstado(p, estado)} />
                      {!p.available && <span className="rounded-md bg-secondary px-1.5 py-1 text-[10px] text-muted-foreground" title="Archivado: no se publica">Archivado</span>}
                      <DownloadMenu onFicha={() => void descargarFicha(p)} onFlyer={() => setFlyerProduct(p)} disabled={downloadingId === p.id} compact label={`Descargar ficha de ${p.name}`} />
                      {!compact && (
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 shrink-0 max-md:h-11 max-md:w-11"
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
                        className="h-8 w-8 shrink-0 max-md:h-11 max-md:w-11"
                        onClick={() => editProduct(p)}
                        aria-label={`Editar ${p.name}`}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 max-md:h-11 max-md:w-11 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100"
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
                      onClick={(event) => event.stopPropagation()}
                      className="block truncate text-xs text-primary hover:underline"
                    >
                      {p.websiteUrl}
                    </a>
                  )}

                  {p.tipo === "inmueble" ? (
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
                  ) : (
                    <div className="rounded-lg border border-success-soft bg-success-tint px-3 py-2 text-xs">
                      {p.costSummary ? (
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                          <span>Costo: <strong>{formatPrice(p.costSummary.totalCostCents, p.currency)}</strong></span>
                          <span className="font-semibold text-success-text">
                            Retorno: {formatPrice(marginOf(p.price, p.costSummary.totalCostCents).marginCents, p.currency)} ({marginOf(p.price, p.costSummary.totalCostCents).marginPct ?? "—"}%)
                          </span>
                        </div>
                      ) : (
                        <span className="text-muted-foreground">Agrega costos para calcular retorno y margen.</span>
                      )}
                    </div>
                  )}

                   {p.tipo === "inmueble" ? <div className="mt-auto flex items-center justify-between gap-3 border-t pt-2">
                      {isAdmin && <div className="flex min-w-0 items-center gap-2">
                        <ContactAvatar name={productAdvisor(p, members)} seed={p.id} size="sm" />
                        <div className="min-w-0">
                          <p className="truncate text-xs font-medium">{productAdvisor(p, members)}</p>
                          <p className="text-[10px] text-muted-foreground">Asesor asignado</p>
                        </div>
                      </div>}
                     <div className="shrink-0 text-right">
                       <p className="text-sm font-bold tabular-nums text-success-text">{formatPrice(commissionCentsOf(p), p.currency)}</p>
                         {isAdmin && <p className="text-[10px] text-muted-foreground">Comisión estimada</p>}
                     </div>
                   </div> : <div className="mt-auto flex items-center justify-between gap-2 border-t pt-2 text-xs text-muted-foreground">
                    <span>Existencias: {p.stock ?? "Consultar"}</span>
                    <span>{p.costSummary ? `${p.costSummary.lineCount} costos` : "Sin receta de costos"}</span>
                  </div>}
                </div>
              </li>
            ))}
            {cards.more && <li aria-hidden>{cards.more}</li>}
          </ul>
        )}
      </div>

      <InventoryInspector
        key={`ficha-${selectedProduct?.id ?? "none"}`}
        product={selectedProduct}
        // De la lista y no de la copia abierta: cambia con el asesor y el estatus.
        webPage={products.find((item) => item.id === selectedProduct?.id)?.webPage}
        open={Boolean(selectedProduct)}
        onClose={() => setSelectedProduct(null)}
        onEdit={() => { if (selectedProduct) editProduct(selectedProduct); }}
        onSend={compact ? undefined : () => { if (selectedProduct) { setSendingProduct(selectedProduct); setSelectedProduct(null); } }}
        onDownload={() => { if (selectedProduct) void descargarFicha(selectedProduct); }}
        onFlyer={() => { if (selectedProduct) setFlyerProduct(selectedProduct); }}
        onDelete={() => { if (selectedProduct) void deleteProduct(selectedProduct.id); }}
        members={members}
        isAdmin={isAdmin}
        error={inspectorError}
        onSave={async (patch) => { if (selectedProduct) await guardarDato(selectedProduct, patch); }}
        onAdvisorChange={(userId) => { if (selectedProduct) void cambiarAsesor(selectedProduct, userId); }}
        onStatusChange={(status) => {
          if (!selectedProduct) return;
          const next = status as (typeof INVENTARIO_ESTADOS)[number];
          setSelectedProduct((current) => current ? { ...current, estado: next, available: !["vendido", "rentado", "retirado", "borrador"].includes(next) } : current);
          void cambiarEstado(selectedProduct, next);
        }}
      />

      <FlyerDialog
        key={`volante-${flyerProduct?.id ?? "none"}`}
        product={flyerProduct}
        availableProducts={products.filter((product) => product.available)}
        onClose={() => setFlyerProduct(null)}
      />

      {adding === "elegir" && (
        <RegisterDialog title={addLabel} question={mode === "productos" ? "¿Cómo quieres agregarlo?" : "¿Cómo quieres agregarla?"} options={ADD_OPTIONS} onClose={() => setAdding(null)} onPick={(id) => (id === "manual" ? startManual() : setAdding("link"))} />
      )}
      {adding === "link" && (
        <LinkImportDialog title={addLabel} maxPhotos={maxPhotos} onClose={() => setAdding(null)} onBack={() => setAdding("elegir")} onManual={startManual} onReady={startFromListing} />
      )}

      {showNew && (
        <div
          className="sheet-overlay fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-overlay p-3 sm:p-6"
          onClick={dismissNew}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={editingId ? `Editar ${form.tipo === "producto" ? "producto" : "propiedad"}` : `Agregar ${form.tipo === "producto" ? "producto" : "propiedad"}`}
            className="form-dialog-shell w-full max-w-6xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="form-dialog-header">
              <div className="min-w-0">
                <h3 className="form-dialog-title flex items-center gap-2.5">{form.tipo === "producto" ? <Package className="h-6 w-6 shrink-0 text-brand-text" strokeWidth={1.8} aria-hidden /> : <House className="h-6 w-6 shrink-0 text-brand-text" strokeWidth={1.8} aria-hidden />}{editingId ? `Editar ${form.tipo === "producto" ? "producto" : "propiedad"}` : `Agregar ${form.tipo === "producto" ? "producto" : "propiedad"}`}</h3>
                <p className="text-xs text-muted-foreground">Paso {FORM_STEPS.findIndex((step) => step.id === formStep) + 1} de {FORM_STEPS.length}</p>
              </div>
              <Button variant="ghost" size="icon" className="h-11 w-11 shrink-0" aria-label="Cerrar" disabled={saving} onClick={dismissNew}>
                <X className="h-5 w-5" />
              </Button>
            </div>

            <FormSections current={formStep} onPick={setFormStep} />

            <div key={formStep} className="form-dialog-scroll">
            {linkReview && formStep === "esencial" && (
              <div role="status" data-link-review className="mb-5 space-y-1.5 rounded-2xl bg-primary p-4 text-sm text-primary-foreground">
                <p className="flex items-center gap-2 font-semibold"><Globe className="h-4 w-4 shrink-0" aria-hidden />Datos leídos de {linkReview.source}</p>
                <p>{linkReview.photos === 0 ? "No se pudieron traer fotos; agrégalas en Fotos." : linkReview.photos === 1 ? "Se trajo 1 foto." : `Se trajeron ${linkReview.photos} fotos.`} Revisa todo antes de guardar, también que el texto no traiga teléfonos de otra persona.</p>
                {linkReview.missing.length > 0 && <p>La página no dice: {linkReview.missing.join(", ")}.</p>}
              </div>
            )}
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-6">
                {formStep === "esencial" && (
                  <>
                    {form.tipo === "inmueble" && <section className="form-dialog-section space-y-4">
                      <SectionTitle icon={MapPin}>Ubicación de la propiedad</SectionTitle>
                      <LocationPicker value={locationValue} onChange={applyLocation} />
                    </section>}
                    <section className="form-dialog-section space-y-4">
                      <SectionTitle icon={form.tipo === "producto" ? Package : House}>{form.tipo === "producto" ? "Datos del producto" : "Tipo de propiedad y operación"}</SectionTitle>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {mode === "ambos" ? (
                          <div className="space-y-1.5">
                            <Label htmlFor="prod-tipo">Tipo de inventario</Label>
                            <select
                              id="prod-tipo"
                              aria-label="Tipo de inventario"
                              className={SELECT_CLASS}
                              value={form.tipo}
                              onChange={(e) => setForm((f) => {
                                const tipo = e.target.value as typeof f.tipo;
                                return tipo === "producto"
                                  ? { ...f, tipo, subtipo: "", financiamiento: "", ubicacion: "", googleMapsUrl: "", recamaras: "", banos: "", autos: "", superficie: "", operacion: "Venta" }
                                  : { ...f, tipo, categoria: "" };
                              })}
                            >
                              <option value="producto">Producto</option>
                              <option value="inmueble">Propiedad</option>
                            </select>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <Label>Inventario</Label>
                            <p className="flex h-10 items-center rounded-xl border bg-subtle px-3 text-sm font-medium">
                              {form.tipo === "producto" ? "Producto" : "Propiedad"}
                            </p>
                          </div>
                        )}
                    {form.tipo === "inmueble" && (
                      <>
                        {isAdmin && <div className="space-y-1.5 sm:col-span-2">
                          <Label htmlFor="prod-propietario">¿De quién es esta propiedad?</Label>
                          <Input
                            id="prod-propietario"
                            value={form.propietario}
                            onChange={(e) => setForm((f) => ({ ...f, propietario: e.target.value }))}
                            placeholder="Nombre del propietario"
                            maxLength={120}
                          />
                        </div>}
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-subtipo">Tipo de propiedad</Label>
                          <select id="prod-subtipo" aria-label="Tipo de propiedad" className={SELECT_CLASS} value={form.subtipo} onChange={(e) => setForm((f) => ({ ...f, subtipo: e.target.value }))}>
                            <option value="">Elige un tipo de propiedad</option>
                            {PROPERTY_SUBTIPOS.map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-operacion">Tipo de operación</Label>
                          <select id="prod-operacion" aria-label="Tipo de operación" className={SELECT_CLASS} value={form.operacion} onChange={(e) => setForm((f) => ({ ...f, operacion: e.target.value, financiamiento: e.target.value === "Renta" ? "" : f.financiamiento }))}>
                            {PROPERTY_OPERACIONES.map((operation) => <option key={operation} value={operation}>{operation}</option>)}
                          </select>
                        </div>
                      </>
                    )}
                        {form.tipo === "producto" && (
                          <div className="space-y-1.5">
                            <Label htmlFor="prod-categoria">Categoría del producto</Label>
                            <Input
                              id="prod-categoria"
                              value={form.categoria}
                              onChange={(e) => setForm((f) => ({ ...f, categoria: e.target.value }))}
                              placeholder="Ej. Servicios profesionales"
                            />
                          </div>
                        )}
                        {form.tipo === "producto" && <div className="space-y-1.5 sm:col-span-2">
                          <Label htmlFor="prod-name">{form.tipo === "producto" ? "Nombre del producto" : "Título del anuncio"} *</Label>
                          <LimitedInput
                            limit={PDF_TEXT_LIMITS.productName}
                            id="prod-name"
                            placeholder={form.tipo === "producto" ? "Ej. Kit de cámaras de seguridad" : "Ej. Casa de 3 recámaras en venta"}
                            value={form.name}
                            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                          />
                        </div>}
                        {form.tipo === "producto" && <div className="space-y-1.5 sm:col-span-2">
                          <Label htmlFor="prod-description">{form.tipo === "producto" ? "Descripción del producto" : "Descripción del anuncio"}</Label>
                          <LimitedTextarea
                            limit={PDF_TEXT_LIMITS.productDescription}
                            id="prod-description"
                            rows={5}
                            placeholder={form.tipo === "producto" ? "Describe el producto y sus beneficios." : "Describe la propiedad y lo que la hace destacar."}
                            value={form.descripcion}
                            onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))}
                          />
                        </div>}
                      </div>
                    </section>

                    <section className="form-dialog-section space-y-4">
                      <SectionTitle icon={CircleDollarSign}>Precio y moneda</SectionTitle>
                      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          <div className="space-y-1.5">
                           <Label htmlFor="prod-precio">{form.tipo === "inmueble" && form.operacion === "Renta" ? "Renta mensual *" : "Precio *"}</Label>
                          <NumberInput
                            id="prod-precio"
                            min={0}
                            placeholder="0.00"
                            value={form.precio}
                            onValueChange={(precio) => setForm((f) => ({ ...f, precio }))}
                          />
                         </div>
                          {form.tipo === "inmueble" && isAdmin && <div className="space-y-1.5">
                           <Label htmlFor="prod-comision">Comisión (%)</Label>
                           <Input id="prod-comision" type="number" min="0" max="100" step="0.01" placeholder="Ej. 4" value={form.comision} onChange={(e) => setForm((f) => ({ ...f, comision: e.target.value }))} />
                           <p className="text-[11px] text-muted-foreground">Se calcula sobre el precio y se suma en Comisiones proyectadas.</p>
                         </div>}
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
                      </div>
                    </section>
                    {form.tipo === "inmueble" && form.operacion === "Venta" && <section className="form-dialog-section space-y-2">
                      <SectionTitle icon={Landmark}>Tipo de financiamiento</SectionTitle>
                      <div role="group" aria-label="Tipo de financiamiento" className="grid gap-2 sm:grid-cols-2">
                        {[...new Set([...FINANCING_OPTIONS, ...parseFinancing(form.financiamiento)])].map((option) => (
                          <label key={option} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-outline-variant bg-surface-bright px-3 text-sm font-medium has-[:checked]:border-primary has-[:checked]:bg-primary/10">
                            <input type="checkbox" className="h-4 w-4 shrink-0 accent-primary" checked={isFinancingSelected(form.financiamiento, option)} onChange={() => setForm((f) => ({ ...f, financiamiento: toggleFinancing(f.financiamiento, option) }))} />
                            {option}
                          </label>
                        ))}
                      </div>
                      <p className="text-[11px] text-text-3">Palomea todos los que acepta la propiedad.</p>
                    </section>}
                    {form.tipo === "inmueble" && <section className="form-dialog-section space-y-2">
                      <SectionTitle icon={FileText}>Título del anuncio</SectionTitle>
                      <Label htmlFor="prod-name">{linkReview ? "Título del anuncio" : "Título generado automáticamente"}</Label>
                      <LimitedInput id="prod-name" limit={PDF_TEXT_LIMITS.productName} value={form.name} readOnly={!editingId && !linkReview} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Se genera con tipo y ubicación" />
                      {editingId && <p className="text-xs text-muted-foreground">Se conserva el título existente; puedes editarlo manualmente.</p>}
                    </section>}
                  </>
                )}

                {formStep === "detalles" && (
                  <>
                    {form.tipo === "inmueble" && (
                      <section className="form-dialog-section space-y-4">
                        <SectionTitle icon={SlidersHorizontal}>Características de la propiedad</SectionTitle>
                        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                          <div className="space-y-1.5"><Label htmlFor="prod-recamaras">Recámaras</Label><Input id="prod-recamaras" inputMode="decimal" value={form.recamaras} onChange={(e) => setForm((f) => ({ ...f, recamaras: e.target.value }))} placeholder="Ej. 3" /></div>
                          <div className="space-y-1.5"><Label htmlFor="prod-banos">Baños</Label><Input id="prod-banos" inputMode="decimal" value={form.banos} onChange={(e) => setForm((f) => ({ ...f, banos: bathroomsInput(e.target.value) }))} placeholder="Ej. 1.5" aria-describedby="prod-banos-ayuda" /><p id="prod-banos-ayuda" className="text-[11px] text-text-3">1.5 es un baño y medio.</p></div>
                          <div className="space-y-1.5"><Label htmlFor="prod-autos">Autos</Label><Input id="prod-autos" inputMode="decimal" value={form.autos} onChange={(e) => setForm((f) => ({ ...f, autos: e.target.value }))} placeholder="Ej. 2" /></div>
                          <div className="space-y-1.5"><Label htmlFor="prod-niveles">Niveles</Label><Input id="prod-niveles" inputMode="decimal" value={form.niveles} onChange={(e) => setForm((f) => ({ ...f, niveles: e.target.value }))} placeholder="Ej. 2" /></div>
                          <div className="space-y-1.5"><Label htmlFor="prod-superficie">Superficie (m²)</Label><NumberInput id="prod-superficie" allowText pad={false} min={0} value={form.superficie} onValueChange={(superficie) => setForm((f) => ({ ...f, superficie }))} placeholder="Ej. 180" /></div>
                          <div className="space-y-1.5"><Label htmlFor="prod-terreno">Terreno (m²)</Label><NumberInput id="prod-terreno" allowText pad={false} min={0} value={form.terreno} onValueChange={(terreno) => setForm((f) => ({ ...f, terreno }))} placeholder="Ej. 220" /></div>
                          <div className="space-y-1.5"><Label htmlFor="prod-construccion">Construcción (m²)</Label><NumberInput id="prod-construccion" allowText pad={false} min={0} value={form.construccion} onValueChange={(construccion) => setForm((f) => ({ ...f, construccion }))} placeholder="Ej. 165" /></div>
                          <div className="space-y-1.5 sm:col-span-2 lg:col-span-3"><Label htmlFor="prod-amenidades">Amenidades</Label><LimitedTextarea id="prod-amenidades" limit={PDF_TEXT_LIMITS.productAmenities} rows={3} value={form.amenidades} onChange={(e) => setForm((f) => ({ ...f, amenidades: e.target.value }))} placeholder="Alberca, terraza, seguridad…" /></div>
                        </div>
                      </section>
                    )}
                    <section className="form-dialog-section space-y-2">
                      <SectionTitle icon={FileText}>Información adicional</SectionTitle>
                      <Label htmlFor="prod-description">Descripción del anuncio</Label>
                      <LimitedTextarea id="prod-description" limit={PDF_TEXT_LIMITS.productDescription} rows={5} placeholder="Describe la propiedad y lo que la hace destacar." value={form.descripcion} onChange={(e) => setForm((f) => ({ ...f, descripcion: e.target.value }))} />
                    </section>
                    <section className="form-dialog-section space-y-2">
                      <SectionTitle icon={Handshake}>Proveedor vinculado</SectionTitle>
                      <ContactPicker label="Proveedor" kinds={["proveedor"]} value={form.supplierId || null} onChange={(id) => setForm((current) => ({ ...current, supplierId: id ?? "" }))} />
                      <p className="text-xs text-muted-foreground">El proveedor queda vinculado a esta ficha y aparece en el resumen comercial.</p>
                    </section>
                    {form.tipo === "producto" && <section className="form-dialog-section space-y-1.5">
                      <Label htmlFor="prod-caracteristicas">Especificaciones del producto</Label>
                      <Textarea
                        id="prod-caracteristicas"
                        aria-label="Especificaciones del producto"
                        rows={6}
                        placeholder="Una especificación por línea: clave: valor\nEj. Garantía: 2 años"
                        value={form.caracteristicas}
                        onChange={(e) => setForm((f) => ({ ...f, caracteristicas: e.target.value }))}
                      />
                      <p className="text-xs text-muted-foreground">Se guardan tal cual y aparecen en la ficha PDF.</p>
                    </section>}
                  </>
                )}

                {formStep === "multimedia" && (
                  <>
                    <section className="form-dialog-section space-y-3">
                      <SectionTitle icon={Camera}>Fotos</SectionTitle>
                      {editingId && <ProductImages productId={editingId} productName={form.name.trim() || (form.tipo === "producto" ? "producto" : "propiedad")} max={maxPhotos} />}
                      {editingId && pendingImages.length > 0 && <p role="status" className="text-sm text-warning-text">Estas fotos aún no se suben. Al guardar se vuelven a intentar.</p>}
                      {(!editingId || pendingImages.length > 0) && <PendingPhotos files={pendingImages} max={maxPhotos} addTile={!editingId} saved={editingId ? 1 : 0} onChange={setPendingImages} />}
                    </section>
                  </>
                )}

                {formStep === "publicacion" && (
                  <>
                    <section className="form-dialog-section grid gap-4 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label htmlFor="prod-estado">Estatus comercial</Label>
                        <select id="prod-estado" aria-label="Estado de la ficha" className={SELECT_CLASS} value={form.estado} onChange={(e) => setForm((f) => ({ ...f, estado: e.target.value as typeof f.estado }))}>
                          {form.tipo === "inmueble" ? <>
                            {!(["disponible", "reservado", "vendido"] as string[]).includes(form.estado) && <option value={form.estado} disabled>{statusLabel(form.estado)}</option>}
                            <option value="disponible">Venta</option>
                            <option value="reservado">Apartado</option>
                            <option value="vendido">Vendido</option>
                          </> : INVENTARIO_ESTADOS.map((estado) => <option key={estado} value={estado}>{estado}</option>)}
                        </select>
                      </div>
                      {form.tipo === "inmueble" && isAdmin && <div className="space-y-1.5">
                        <Label htmlFor="prod-asesor">Asesor responsable</Label>
                        <select id="prod-asesor" aria-label="Asesor asignado" className={SELECT_CLASS} value={form.asesorId || "__none"} onChange={(event) => {
                          const value = event.target.value;
                          const member = members.find((item) => item.userId === value);
                          setForm((current) => ({ ...current, asesor: value === "__none" ? "" : (member?.name || member?.email || current.asesor), asesorId: member?.userId ?? "" }));
                        }}>
                          <option value="__none">Todos los asesores</option>
                          {members.map((member) => <option key={member.userId} value={member.userId}>{member.name || member.email} · {teamRoleLabel(member.role ?? "member")}</option>)}
                          {form.asesorId && !members.some((member) => member.userId === form.asesorId) && <option value={form.asesorId}>{form.asesor || "Asesor anterior"}</option>}
                        </select>
                      </div>}
                      {form.tipo === "producto" && (
                        <div className="space-y-1.5">
                          <Label htmlFor="prod-stock">Inventario (piezas)</Label>
                          <NumberInput id="prod-stock" decimals={0} min={0} placeholder="Vacío = sin control" value={form.stock} onValueChange={(stock) => setForm((f) => ({ ...f, stock }))} />
                        </div>
                      )}
                      <div className="space-y-1.5 sm:col-span-2">
                        <Label htmlFor="prod-short">Descripción para envío automático por canales de comunicación</Label>
                        <LimitedInput id="prod-short" limit={PDF_TEXT_LIMITS.productShortDescription} placeholder={form.tipo === "producto" ? "Ej. Kit de seguridad con instalación" : "Ej. Casa de 3 recámaras con jardín"} value={form.shortDescription} onChange={(e) => setForm((f) => ({ ...f, shortDescription: e.target.value }))} />
                      </div>
                    </section>
                    {form.tipo === "producto" && (
                      <section className="form-dialog-section space-y-1.5">
                        <Label>Costos de producción</Label>
                        <p className="text-xs text-muted-foreground">Los insumos de una unidad; el costo y margen se calculan solos.</p>
                        <ProductCosts productId={editingId} productName={form.name.trim() || "producto"} priceCents={priceCentsOf(form.precio)} />
                      </section>
                    )}
                  </>
                )}

              </div>

              <aside className="space-y-4 rounded-xl bg-subtle p-4">
                <h4 className="text-sm font-semibold">Resumen</h4>
                <div className="space-y-2 text-xs">
                  <p className="truncate font-medium">{form.name || "Sin título"}</p>
                  <p className="text-muted-foreground">{form.tipo === "producto" ? "Producto" : `${form.subtipo || "Propiedad"} · ${form.operacion}`}</p>
                  <InventoryStatusPill estado={form.estado} />
                  {form.tipo === "inmueble" && form.financiamiento && <p className="text-muted-foreground">{form.financiamiento}</p>}
                    <p className="text-lg font-bold tabular-nums">{form.precio ? formatPrice(Math.round(parseAmountInput(form.precio) * 100)) : "—"} {form.moneda}</p>
                     {form.tipo === "inmueble" && isAdmin && <p className="font-semibold text-success-text">Comisión estimada: {form.precio ? formatPrice(Math.round(parseAmountInput(form.precio) * commissionRateBpsOf(form.comision) / 10_000 * 100)) : "—"}</p>}
                  {form.tipo === "inmueble" && <p className="text-muted-foreground">{form.ubicacion || "Sin ubicación"}</p>}
                </div>
                {form.tipo === "inmueble" && <div className="grid grid-cols-4 gap-1 border-t pt-3 text-center text-[11px]">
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
                </div>}
              </aside>
            </div>
            </div>

            {formError && <p role="alert" className="mx-6 mt-2 rounded-xl border border-danger-soft bg-danger-tint px-4 py-2 text-sm text-danger-text">{formError}</p>}
            <div className="form-dialog-footer !flex-nowrap items-center">
              {formStep !== "esencial" && (
                <Button variant="outline" className="h-12 !flex-none rounded-xl sm:mr-auto" onClick={() => {
                  const index = FORM_STEPS.findIndex((s) => s.id === formStep);
                  setFormStep(FORM_STEPS[index - 1]!.id);
                }}>Anterior</Button>
              )}
              {formStep !== "publicacion" ? (
                <Button className="h-12 rounded-xl text-base sm:min-w-64" onClick={() => {
                  const index = FORM_STEPS.findIndex((s) => s.id === formStep);
                  setFormStep(FORM_STEPS[index + 1]!.id);
                }}>Siguiente</Button>
              ) : (
                <Button className="h-12 rounded-xl text-base sm:min-w-64" disabled={saving} onClick={() => void saveProduct()}>
                  <Save className="h-5 w-5" strokeWidth={1.8} aria-hidden />
                  {saving ? "Guardando…" : editingId ? "Guardar cambios" : `Guardar ${form.tipo === "producto" ? "producto" : "propiedad"}`}
                </Button>
              )}
              <FormActionsMenu disabled={saving} actions={[
                ...(formStep !== "publicacion" ? [{ label: editingId ? "Guardar cambios" : "Guardar ahora", run: () => void saveProduct() }] : []),
                { label: "Guardar como borrador", run: () => void saveProduct(true) },
                { label: "Cancelar", run: dismissNew },
              ]} />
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
