"use client";

import { TAX_RATE } from "@/lib/business-settings";
import { useCallback, useEffect, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import { LimitedInput, LimitedTextarea } from "@/components/ui/limited-field";
import { PDF_TEXT_LIMITS } from "@/lib/pdf-text-limits";
import { Label } from "@/components/ui/label";
import { ContactPicker, PEOPLE_KINDS } from "@/components/contact-picker";
import type { ProductImageDto } from "@/lib/catalog/dto";
import { ItemPhoto } from "./item-photo";
import { CurrencyField } from "@/components/finance/form-dialog";
import { QuoteItem, formatQuoteAmount } from "./shared";

interface CatalogProduct {
  id: string;
  name: string;
  price: number;
  currency: string;
  available: boolean;
  stock: number | null;
  shortDescription?: string | null;
  /** Portada del catálogo: la foto que la partida va a congelar al guardar. */
  primaryImage?: ProductImageDto | null;
}

const EMPTY_ITEM: QuoteItem = { name: "", quantity: 1, unitPrice: 0 };

function computeSubtotal(items: QuoteItem[]): number {
  return items.reduce((sum, it) => sum + it.quantity * it.unitPrice, 0);
}

export function NewQuoteDialog({
  onClose,
  onCreated,
  initial,
  chargeTax = true,
}: {
  onClose: () => void;
  onCreated: () => void;
  /** Lo que dice Ajustes › Cotizaciones; solo cuenta al crear. */
  chargeTax?: boolean;
  initial?: { id: string; currency: string; items: QuoteItem[]; contactId: string | null; clientPhone?: string | null; contactPhone?: string | null; discountType: string | null; discountValue: number | null; taxRate: number; validUntil: string | null; message: string | null; paymentMethod: Record<string, unknown> | null };
}) {
  const [currency, setCurrency] = useState(initial?.currency ?? "MXN");
  const [items, setItems] = useState<QuoteItem[]>(initial ? initial.items.map((item) => ({ ...item, unitPrice: item.unitPrice / 100 })) : [{ ...EMPTY_ITEM }]);
  const [discountType, setDiscountType] = useState(initial?.discountType ?? "none");
  const [discountValue, setDiscountValue] = useState(initial?.discountValue != null ? String(initial.discountValue / (initial.discountType === "fixed" ? 100 : 1)) : "");
  const [taxRate, setTaxRate] = useState(String(initial?.taxRate ?? (chargeTax ? TAX_RATE : 0)));
  const [validDays, setValidDays] = useState("30");
  const [notes, setNotes] = useState(initial?.message ?? "");
  const [paymentConditions, setPaymentConditions] = useState(() => {
    if (!initial?.paymentMethod) return "";
    const pm = initial.paymentMethod as Record<string, unknown>;
    return pm.conditions ? String(pm.conditions) : "";
  });
  const [contactId, setContactId] = useState<string | null>(initial?.contactId ?? null);
  // El teléfono de la cotización arranca con el del contacto si ya lo hay: es
  // el número que se imprime, y corregirlo aquí no toca la ficha del contacto.
  const [clientPhone, setClientPhone] = useState(
    initial?.clientPhone ?? initial?.contactPhone ?? ""
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);

  useEffect(() => {
    fetch("/api/catalog")
      .then((r) => r.json())
      .then((d: { products: CatalogProduct[] }) => setCatalog(d.products.filter((p) => p.available)))
      .catch(() => {});
  }, []);

  const addItem = useCallback(() => {
    setItems((prev) => [...prev, { ...EMPTY_ITEM }]);
  }, []);

  const removeItem = useCallback((index: number) => {
    setItems((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const updateItem = useCallback((index: number, field: keyof QuoteItem, value: string | number) => {
    setItems((prev) =>
      prev.map((it, i) => (i === index ? { ...it, [field]: value } : it))
    );
  }, []);

  const selectCatalogProduct = useCallback((index: number, productId: string) => {
    const product = catalog.find((p) => p.id === productId);
    if (!product) return;
    // La moneda la pone el primer producto; mezclar dos la rechaza el servidor con un aviso claro.
    setCurrency(product.currency);
    setItems((prev) =>
      prev.map((it, i) => {
        if (i !== index) return it;
        const quantity = product.stock !== null && product.stock > 0
          ? Math.min(it.quantity || 1, product.stock)
          : it.quantity || 1;
        return {
          ...it,
          productId: product.id,
          name: product.name,
          unitPrice: product.price / 100,
          quantity,
          // La descripción corta del catálogo viaja con la partida: en el
          // PDF se imprime bajo el nombre. El texto ya escrito a mano se
          // conserva si el producto no trae una.
          description: product.shortDescription?.trim()
            ? product.shortDescription
            : it.description,
          // La portada actual del producto: al guardar, el servidor congela
          // ESTA foto en la partida, y es la que se imprime en el PDF.
          imageUrl: product.primaryImage?.url ?? null,
        };
      })
    );
  }, [catalog]);

  /** Stock del producto vinculado a esta partida (null = sin control). */
  function itemStock(item: QuoteItem): number | null {
    if (!item.productId) return null;
    const product = catalog.find((p) => p.id === item.productId);
    return product ? product.stock : null;
  }

  const subtotal = computeSubtotal(items);
  const discount =
    discountType === "fixed"
      ? Number(discountValue) || 0
      : discountType === "percentage"
        ? (subtotal * (Number(discountValue) || 0)) / 100
        : 0;
  const taxable = subtotal - discount;
  const tax = taxable * ((Number(taxRate) || 0) / 100);
  const total = taxable + tax;

  async function handleSave() {
    const validItems = items.filter((it) => it.name.trim() && it.unitPrice > 0);
    if (validItems.length === 0) return;
    setSaving(true);
    setError("");
    const response = await fetch(initial ? `/api/quotes/${initial.id}` : "/api/quotes", {
      method: initial ? "PATCH" : "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        contactId,
        clientPhone: clientPhone.trim() || null,
        items: validItems.map((item) => ({
          ...item,
          productId: item.productId ?? undefined,
          unitPrice: Math.round(item.unitPrice * 100),
        })),
        discountType: discountType === "none" ? null : discountType,
        discountValue: discountValue ? (discountType === "fixed" ? Math.round(Number(discountValue) * 100) : Math.round(Number(discountValue))) : undefined,
        // `Number("")` es 0: sin este tope, borrar el campo dejaba la cotización
        // «sin IVA» sin querer y un 16.5 rebotaba contra el `z.int()` de la API.
        taxRate: Math.max(0, Math.min(100, Math.round(Number(taxRate) || 0))),
        validDays: Number(validDays) || 30,
        currency,
        // Van tal cual, no `|| undefined`: vaciar Notas tiene que borrarlas, y un
        // `undefined` aquí hace que el backend conserve el texto viejo.
        notes,
        paymentConditions,
      }),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) { setError((await response?.json())?.error?.message ?? "No se pudo guardar la cotización"); return; }
    onCreated();
  }

  return (
    <div
      className="sheet-overlay fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-overlay p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={initial ? "Editar cotización" : "Crear cotización"}
        className="form-dialog-shell my-auto max-w-4xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="form-dialog-header">
          <h3 className="form-dialog-title">{initial ? "Editar cotización" : "Crear cotización"}</h3>
          <Button variant="ghost" size="sm" onClick={onClose} aria-label="Cerrar">
            <X className="h-4 w-4" />
          </Button>
        </header>

        <div className="form-dialog-scroll">
        <section className="form-dialog-section space-y-4">
        <h4 className="form-dialog-section-title">Cliente y conceptos</h4>
        <div className="space-y-4">
          {error && <p role="alert" className="form-status--danger rounded-xl border px-4 py-3">{error}</p>}
          <ContactPicker value={contactId} onChange={setContactId} kinds={PEOPLE_KINDS} />
          <div className="space-y-1.5">
            <Label htmlFor="quote-client-phone">Teléfono del cliente</Label>
            <Input
              id="quote-client-phone"
              value={clientPhone}
              onChange={(e) => setClientPhone(e.target.value)}
              placeholder="Ej: 55 1234 5678"
              inputMode="tel"
            />
            <p className="text-xs text-muted-foreground">
              Es el número que se imprime en la cotización. Vale aunque no
              exista un contacto guardado.
            </p>
          </div>
          <div>
            <Label className="mb-2 block">Items</Label>
            <div className="space-y-3">
              {items.map((item, i) => (
                <div key={i} className="space-y-2 rounded-md border p-3">
                  <div className="flex items-start gap-2">
                    {item.imageUrl ? <ItemPhoto url={item.imageUrl} name={item.name} /> : null}
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex gap-2 max-md:flex-col">
                        <LimitedInput
                          wrapperClassName="flex-1"
                          limit={PDF_TEXT_LIMITS.itemName}
                          placeholder="Nombre del item"
                          value={item.name}
                          onChange={(e) => updateItem(i, "name", e.target.value)}
                          list={`catalog-names-${i}`}
                        />
                        <datalist id={`catalog-names-${i}`}>
                          {catalog.map((p) => (
                            <option key={p.id} value={p.name} />
                          ))}
                        </datalist>
                        <select
                          aria-label={`Producto del catálogo para la partida ${i + 1}`}
                          className="h-9 min-w-0 max-w-[45%] max-md:max-w-none rounded-md border border-input bg-background px-2 text-sm"
                          value=""
                          onChange={(e) => {
                            if (e.target.value) selectCatalogProduct(i, e.target.value);
                          }}
                        >
                          <option value="">Inventario…</option>
                          {catalog.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name} — {formatQuoteAmount(p.price / 100, p.currency)}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <div className="min-w-0 flex-1">
                          <Label className="text-xs text-muted-foreground">Cantidad</Label>
                          <NumberInput
                            decimals={0}
                            min={1}
                            max={itemStock(item) ?? undefined}
                            value={item.quantity}
                            onValueChange={(value) => updateItem(i, "quantity", Math.max(Number(value) || 1, 1))}
                          />
                          {itemStock(item) !== null && (
                            <p className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[11px] font-medium ${itemStock(item)! <= 0 ? "form-status--danger" : "form-status--success"}`}>
                              {itemStock(item)! <= 0
                                ? "Agotado en inventario"
                                : `Inventario: ${itemStock(item)} pieza${itemStock(item) === 1 ? "" : "s"}`}
                            </p>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <Label className="text-xs text-muted-foreground">Precio unitario</Label>
                          <NumberInput
                            min={0}
                            value={item.unitPrice || ""}
                            onValueChange={(value) => updateItem(i, "unitPrice", Number(value))}
                          />
                        </div>
                      </div>
                    </div>
                    {items.length > 1 && (
                      <Button
                        variant="ghost"
                        size="icon"
                        className="mt-6 shrink-0"
                        onClick={() => removeItem(i)}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <Button variant="outline" size="sm" className="mt-2" onClick={addItem}>
              + Agregar concepto
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label>Descuento</Label>
              <select
                value={discountType}
                onChange={(e) => setDiscountType(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="none">Sin descuento</option>
                <option value="fixed">Monto fijo</option>
                <option value="percentage">Porcentaje</option>
              </select>
            </div>
            {discountType !== "none" && (
              <div className="space-y-1.5">
                <Label>Valor descuento</Label>
                <NumberInput
                  min={0}
                  pad={discountType === "fixed"}
                  value={discountValue}
                  onValueChange={setDiscountValue}
                />
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <CurrencyField value={currency} onChange={setCurrency} />
            <div className="space-y-1.5">
              <Label htmlFor="quote-tax">IVA (%)</Label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm sm:min-h-9">
                <input type="checkbox" className="h-5 w-5 shrink-0" checked={Number(taxRate) > 0}
                  onChange={(e) => setTaxRate(e.target.checked ? String(initial?.taxRate || TAX_RATE) : "0")} />
                Cobrar IVA
              </label>
              <Input
                id="quote-tax"
                type="number"
                min="0"
                disabled={!(Number(taxRate) > 0)}
                value={taxRate}
                onChange={(e) => setTaxRate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Vigencia (días)</Label>
              <Input
                type="number"
                min="1"
                value={validDays}
                onChange={(e) => setValidDays(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quote-notes">Notas</Label>
            <LimitedTextarea
              id="quote-notes"
              limit={PDF_TEXT_LIMITS.quoteNotes}
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="quote-payment-conditions">Condiciones de pago</Label>
            <LimitedTextarea
              id="quote-payment-conditions"
              limit={PDF_TEXT_LIMITS.quotePaymentConditions}
              rows={2}
              value={paymentConditions}
              onChange={(e) => setPaymentConditions(e.target.value)}
              placeholder="Ej: 50% anticipo, 50% contra entrega. Pago por transferencia bancaria."
            />
            <p className="text-xs text-muted-foreground">
              Se imprime dentro del apartado NOTAS del PDF, debajo de las notas
              de arriba.
            </p>
          </div>

          <div className="rounded-md bg-secondary p-3 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Subtotal</span>
              <span>{formatQuoteAmount(subtotal, currency)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-destructive">
                <span>Descuento</span>
                <span>-{formatQuoteAmount(discount, currency)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span className="text-muted-foreground">IVA ({Number(taxRate) || 0}%)</span>
              <span>{formatQuoteAmount(tax, currency)}</span>
            </div>
            <div className="mt-1 flex justify-between border-t border-border-strong pt-1 font-semibold">
              <span>Total</span>
              <span>{formatQuoteAmount(total, currency)}</span>
            </div>
          </div>

        </div>
        </section>
        </div>
          <div className="form-dialog-footer">
            <Button variant="outline" onClick={onClose}>
              Cancelar
            </Button>
            <Button
              disabled={saving || items.every((it) => !it.name.trim() || it.unitPrice <= 0)}
              onClick={() => void handleSave()}
            >
              {saving ? "Guardando…" : "Guardar cotización"}
            </Button>
          </div>
      </div>
    </div>
  );
}
