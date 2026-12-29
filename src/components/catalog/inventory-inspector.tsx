"use client";

import { useState } from "react";
import Image from "next/image";
import { Bath, BedDouble, Car, ChevronLeft, ChevronRight, Images, MapPin, Ruler, Send, Trash2, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { lighterImage } from "@/lib/product-images";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { InspectorHeader, InspectorPanel } from "@/components/inspector-panel";
import type { ProductImageDto } from "@/lib/catalog/dto";
import { INVENTARIO_ESTADOS } from "@/lib/catalog-schema";
import { inventoryCodeFromId } from "@/lib/catalog/code";
import { InlineField } from "@/components/ui/inline-field";
import { parseMoneyToCents } from "@/lib/money";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { MemberPicker, type CrmMember } from "@/components/member-picker";
import { PropertyWebsite } from "@/components/catalog/property-website";
import type { PropertyPage } from "@/lib/inventory-landing";
import { DownloadMenu } from "@/components/catalog/download-menu";
import { googleMapsRouteUrl } from "@/lib/google-maps-location";
import { isCoordinateKey, propertySpecs as readPropertySpecs } from "@/lib/catalog/property-specs";

export type InventoryProduct = {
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
  available: boolean;
  assignedUserId: string | null;
  supplierId?: string | null;
  supplierName?: string | null;
  primaryImage: ProductImageDto | null;
  images: ProductImageDto[];
  costSummary: { totalCostCents: number; lineCount: number } | null;
};

function money(amount: number, currency = "MXN") {
  return new Intl.NumberFormat("es-MX", { style: "currency", currency }).format(amount / 100);
}

function value(product: InventoryProduct, keys: string[]) {
  const entries = Object.entries(product.caracteristicas ?? {});
  const found = entries.find(([key]) => keys.includes(key.trim().toLowerCase()));
  return found?.[1] ?? "—";
}

function code(product: InventoryProduct) {
  return value(product, ["código", "codigo", "code"]) === "—"
    ? inventoryCodeFromId(product.id)
    : value(product, ["código", "codigo", "code"]);
}

export function InventoryInspector({
  product,
  webPage,
  open,
  onClose,
  onEdit,
  onSend,
  onDownload,
  onFlyer,
  onDelete,
  onStatusChange,
  members,
  isAdmin,
  onAdvisorChange,
  onSave,
  error,
}: {
  product: InventoryProduct | null;
  /** Su página pública; solo las propiedades la llevan. */
  webPage?: PropertyPage | null;
  open: boolean;
  onClose: () => void;
  onEdit: () => void;
  onSend?: () => void;
  onDownload: () => void;
  onFlyer: () => void;
  onDelete: () => void;
  onStatusChange: (status: (typeof INVENTARIO_ESTADOS)[number]) => void;
  members: CrmMember[];
  isAdmin: boolean;
  onAdvisorChange: (userId: string | null) => void;
  /** Guarda solo lo que cambió; lanza el motivo si el servidor lo rechaza. */
  onSave: (patch: Record<string, unknown>) => Promise<void>;
  error: string;
}) {
  const [activeImage, setActiveImage] = useState(0);
  const [imageOpen, setImageOpen] = useState(false);
  if (!product) return null;
  const images = product.images?.length ? product.images : product.primaryImage ? [product.primaryImage] : [];
  const currentImage = images[Math.min(activeImage, Math.max(images.length - 1, 0))];
  function navigateImage(direction: -1 | 1) {
    if (images.length < 2) return;
    setActiveImage((current) => (current + direction + images.length) % images.length);
  }
  const isProperty = product.tipo === "inmueble";
  const locationParts = [
    value(product, ["ciudad", "city", "town"]),
    value(product, ["colonia", "fraccionamiento", "neighbourhood"]),
    [value(product, ["calle", "street", "road"]), value(product, ["número exterior", "numero exterior", "house_number"])].filter((part) => part !== "—").join(" "),
    value(product, ["código postal", "codigo postal", "postcode"]),
  ].filter((part) => part && part !== "—");
  const location = locationParts.length
    ? locationParts.join(", ")
    : value(product, ["ubicación", "ubicacion", "location", "ciudad"]);
  const owner = value(product, ["propietario", "dueño", "dueno", "owner"]);
  const storedMapsUrl = value(product, ["_enlacegooglemaps", "enlace google maps", "google maps", "url maps"]);
  const known = (keys: string[]) => value(product, keys).replace(/^—$/, "");
  const routeUrl = isProperty
    ? googleMapsRouteUrl({
        latitude: known(["latitud", "latitude", "lat"]),
        longitude: known(["longitud", "longitude", "lon", "lng"]),
        mapsUrl: storedMapsUrl === "—" ? "" : storedMapsUrl,
        address: location === "—" ? "" : [location, known(["estado", "state"])].filter(Boolean).join(", "),
      })
    : null;
  const commissionAmount = product.commissionAmountCents ?? Math.round(product.price * (product.commissionRateBps ?? 0) / 10_000);
  const operation = value(product, ["operación", "operacion", "operation"]);
  const specIcons: Record<string, LucideIcon> = { surface: Ruler, rooms: BedDouble, bathrooms: Bath, parking: Car };
  const propertySpecs = readPropertySpecs(product.caracteristicas).map((spec) => ({
    Icon: specIcons[spec.key]!, label: spec.label, text: spec.value,
  }));
  const additionalCharacteristics = Object.entries(product.caracteristicas ?? {}).filter(([key]) =>
    !["código", "codigo", "code", "propietario", "dueño", "dueno", "owner", "ubicación", "ubicacion", "location", "ciudad", "asesor", "asesorid", "advisor", "agente", "operación", "operacion", "operation", "supplierid"].includes(key.trim().toLowerCase())
    && !/^rd[a-z0-9]{10,}$/i.test(key.trim())
    && !isCoordinateKey(key)
  );

  const currency = product.currency ?? "MXN";
  const text = (key: string) => (next: string) => onSave({ [key]: next || null });
  /** Las características viajan juntas: se cambia una y se conservan las demás. */
  const saveCharacteristic = (key: string) => (next: string) => {
    const characteristics = { ...(product.caracteristicas ?? {}) };
    if (next) characteristics[key] = next; else delete characteristics[key];
    return onSave({ caracteristicas: characteristics });
  };
  const keyOf = (keys: string[], fallback: string) =>
    Object.keys(product.caracteristicas ?? {}).find((key) => keys.includes(key.trim().toLowerCase())) ?? fallback;
  const ownerKey = keyOf(["propietario", "dueño", "dueno", "owner"], "Propietario");

  return (
    <InspectorPanel open={open} onClose={onClose} title={`Ficha de ${isProperty ? "propiedad" : "producto"}`}>
      <InspectorHeader
        title={product.name}
        subtitle={`${code(product)} · ${isProperty ? "Propiedad" : "Producto"}`}
        onClose={onClose}
        actions={
          <>
            <DownloadMenu onFicha={onDownload} onFlyer={onFlyer} compact label="Descargar" />
          </>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="space-y-5">
          {currentImage ? (
            <div className="space-y-2">
              <button type="button" onClick={() => setImageOpen(true)} aria-label={`Ampliar foto de ${product.name}`} className="block aspect-[16/9] w-full overflow-hidden rounded-xl border bg-subtle">
                <Image src={lighterImage(currentImage.url, "preview")} alt={currentImage.altText ?? product.name} width={1280} height={720} unoptimized className="h-full w-full object-cover" />
                <span className="sr-only">Abrir fotografía en grande</span>
              </button>
              {imageOpen && (
                <div role="dialog" aria-modal="true" aria-label={`Fotografía de ${product.name}`} className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4" onClick={() => setImageOpen(false)}>
                  <button type="button" aria-label="Cerrar fotografía" onClick={() => setImageOpen(false)} className="absolute right-4 top-4 rounded-full bg-black/60 p-3 text-white hover:bg-black/80"><X className="h-6 w-6" /></button>
                  <Image src={currentImage.url} alt={currentImage.altText ?? product.name} width={1600} height={1200} unoptimized className="max-h-full max-w-full object-contain" onClick={(event) => event.stopPropagation()} />
                  {images.length > 1 && <>
                    <button type="button" aria-label="Foto anterior" onClick={(event) => { event.stopPropagation(); navigateImage(-1); }} className="absolute left-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/65 text-white shadow-lg transition hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:left-6"><ChevronLeft className="h-7 w-7" aria-hidden /></button>
                    <button type="button" aria-label="Foto siguiente" onClick={(event) => { event.stopPropagation(); navigateImage(1); }} className="absolute right-3 top-1/2 grid h-12 w-12 -translate-y-1/2 place-items-center rounded-full border border-white/20 bg-black/65 text-white shadow-lg transition hover:bg-black/85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white sm:right-6"><ChevronRight className="h-7 w-7" aria-hidden /></button>
                    <span aria-live="polite" className="absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/65 px-3 py-1.5 text-xs font-medium text-white">Foto {activeImage + 1} de {images.length}</span>
                  </>}
                </div>
              )}

              {images.length > 1 && (
                <div className="flex gap-2 overflow-x-auto pb-1">
                  {images.map((image, index) => (
                    <button key={image.id} type="button" aria-label={`Ver foto ${index + 1}`} onClick={() => setActiveImage(index)} className={`h-12 w-16 shrink-0 overflow-hidden rounded-md border ${activeImage === index ? "border-primary" : "opacity-60"}`}>
                      <Image src={lighterImage(image.fichaUrl ?? image.url, "thumb")} alt="" width={128} height={96} unoptimized className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex h-40 items-center justify-center rounded-xl border bg-subtle text-sm text-muted-foreground">Sin fotografía</div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Badge>{isProperty ? "Propiedad" : "Producto"}</Badge>
            {operation !== "—" && <Badge variant="outline">{operation}</Badge>}
            {!product.available && <Badge variant="secondary">Archivado</Badge>}
            <label className="ml-auto inline-flex items-center gap-2 text-xs text-muted-foreground">
              Estatus
              <select aria-label="Cambiar estatus" value={product.estado} onChange={(event) => onStatusChange(event.target.value as (typeof INVENTARIO_ESTADOS)[number])} className="rounded-md border bg-card px-2 py-1 text-xs text-foreground">
                {!["disponible", "reservado", "vendido"].includes(product.estado) && <option value={product.estado} disabled>{product.estado.charAt(0).toUpperCase() + product.estado.slice(1)}</option>}
                <option value="disponible">Venta</option>
                <option value="reservado">Apartado</option>
                <option value="vendido">Vendido</option>
              </select>
            </label>
          </div>
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          <section className="rounded-xl border bg-card p-4">
            <InlineField
              label="Precio" kind="money" required value={(product.price / 100).toFixed(2)} display={money(product.price, currency)}
              valueClassName="text-2xl font-bold tabular-nums max-md:text-2xl"
              onSave={async (next) => {
                const cents = parseMoneyToCents(next);
                if (cents === null) throw new Error("Captura un precio válido, como 1,200,000.00.");
                await onSave({ price: cents });
              }}
            />
            <InlineField className="mt-3" label="Nombre" value={product.name} required limit={PDF_TEXT_LIMITS.productName} onSave={(name) => onSave({ name })} />
            <InlineField className="mt-3" label="Descripción corta" value={product.shortDescription ?? ""} limit={PDF_TEXT_LIMITS.productShortDescription} onSave={text("shortDescription")} />
          </section>

          {isProperty ? (
            <div className="grid grid-cols-4 divide-x rounded-xl border bg-subtle py-3 text-center">
              {propertySpecs.map(({ Icon, label, text }) => <div key={label}><Icon className="mx-auto h-4 w-4 text-muted-foreground" /><p className="mt-1 text-[11px] font-medium text-field-label">{label}</p><p className="text-sm font-semibold">{text}</p></div>)}
            </div>
          ) : product.costSummary ? (
            <section className="rounded-xl border border-success-soft bg-success-tint p-4 text-sm">
              <p>Costo total: <strong>{money(product.costSummary.totalCostCents, product.currency ?? "MXN")}</strong></p>
              <p className="mt-1 text-success-text">{product.costSummary.lineCount} insumo(s) configurado(s)</p>
            </section>
          ) : null}

          <section className="space-y-3 rounded-xl border p-4">
            <h3 className="text-sm font-semibold">Información</h3>
            {isProperty && <Detail label="Ubicación" value={location} icon={<MapPin className="h-4 w-4" />} />}
            {routeUrl && <a href={routeUrl} title="Traza la ruta desde donde estás hasta la propiedad" target="_blank" rel="noopener noreferrer" className="inline-flex rounded-sm text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-soft focus-visible:ring-offset-2">Abrir ruta en Google Maps</a>}
            {isProperty && isAdmin && (
              <div className="space-y-1">
                <MemberPicker members={members} value={product.assignedUserId} onChange={onAdvisorChange} label="Asesor asignado" labelClassName="text-xs font-bold text-foreground" emptyLabel="Todos los asesores" />
              </div>
            )}
            {isAdmin && product.supplierName && <Detail label="Proveedor" value={product.supplierName} />}
            {isProperty && (isAdmin ? (
              <InlineField
                label="Comisión (%)" value={product.commissionRateBps == null ? "" : String(product.commissionRateBps / 100)}
                display={`${(product.commissionRateBps ?? 0) / 100}% · ${money(commissionAmount, currency)}`}
                onSave={async (next) => {
                  const rate = Number(next.replace("%", "").trim() || "0");
                  if (!Number.isFinite(rate) || rate < 0 || rate > 100) throw new Error("Escribe un porcentaje entre 0 y 100.");
                  await onSave({ commissionRateBps: Math.round(rate * 100) });
                }}
              />
            ) : <Detail label="Comisión" value={money(commissionAmount, currency)} />)}
            {(isProperty || isAdmin) && <PropertyWebsite written={product.websiteUrl} page={webPage} onSave={isAdmin ? text("websiteUrl") : undefined} />}
            {isProperty
              ? isAdmin ? <InlineField label="Propietario" value={owner === "—" ? "" : owner} limit={500} onSave={saveCharacteristic(ownerKey)} /> : null
              : <Detail label="Código" value={code(product)} />}
          </section>

          <section className="space-y-2">
            <InlineField label="Descripción" kind="area" value={product.description ?? ""} limit={PDF_TEXT_LIMITS.productDescription} valueClassName="leading-relaxed" onSave={text("description")} />
          </section>

          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Características adicionales</h3>
            {additionalCharacteristics.length ? (
              <div className="grid gap-x-5 gap-y-3 sm:grid-cols-2">
                {additionalCharacteristics.map(([key, current]) => <InlineField key={key} label={key} value={current} limit={500} onSave={saveCharacteristic(key)} />)}
              </div>
            ) : <p className="text-sm text-muted-foreground">Sin características adicionales.</p>}
          </section>

          <div className="flex flex-wrap gap-2 border-t pt-4">
            {onSend && <Button variant="outline" onClick={onSend}><Send className="mr-2 h-4 w-4" />Enviar</Button>}
            <Button variant="outline" onClick={onEdit}><Images className="mr-2 h-4 w-4" />{isProperty ? "Fotos, ubicación y más" : "Fotos, costos y más"}</Button>
            <Button variant="outline" className="text-destructive" onClick={onDelete}><Trash2 className="mr-2 h-4 w-4" />Eliminar</Button>
          </div>
        </div>
      </div>
    </InspectorPanel>
  );
}

function Detail({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  return <div className="flex min-w-0 items-center gap-2"><span className="shrink-0 text-muted-foreground">{icon}</span><div className="min-w-0"><p className="text-xs font-bold text-foreground">{label}</p><p className="truncate text-sm font-medium">{value || "Sin capturar"}</p></div></div>;
}
