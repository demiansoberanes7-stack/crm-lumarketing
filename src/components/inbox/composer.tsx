"use client";

import { useEffect, useRef, useState } from "react";
import {
  FileText,
  Mic,
  Package,
  Paperclip,
  Plus,
  Search,
  Send,
  Smile,
  UserRound,
  X,
} from "lucide-react";
import type { ConversationDto } from "@/lib/types";
import { cn } from "@/lib/utils";
import { formatMoneyCents } from "@/lib/money";
import { supportsVoiceNotes } from "@/lib/voice-note/encode";
import { formatBytes, formatRemaining } from "./helpers";
import { EmojiRow } from "@/components/effects/parts";
import { useEffectsOn } from "@/components/effects/context";
import { VoiceRecorder } from "./voice-recorder";

type AttachPanel = "product" | "contact" | null;
type ShareProduct = {
  id: string;
  name: string;
  tipo: string;
  estado: string;
  price: number;
  currency: string | null;
  stock: number | null;
  available: boolean;
  primaryImage: { url: string } | null;
};

const SEND_PRODUCT_CHANNELS = ["whatsapp", "instagram", "messenger"];
const ARCHIVED_STATES = ["vendido", "rentado", "retirado", "borrador"];

function archivedProduct(product: ShareProduct): boolean {
  return ARCHIVED_STATES.includes(product.estado) || !product.available;
}

function productStockLabel(product: ShareProduct): string {
  if (product.stock === 0) return "Agotado";
  if (product.stock === null) return "Consultar";
  return `${product.stock} pieza${product.stock === 1 ? "" : "s"}`;
}

function productStatusClass(product: ShareProduct): string {
  if (archivedProduct(product) || product.stock === 0) {
    return "border-danger-soft bg-danger-tint text-danger-text";
  }
  if (product.estado === "reservado") {
    return "border-warning-soft bg-warning-tint text-warning-text";
  }
  return "border-success-soft bg-success-tint text-success-text";
}

export function Composer({
  conversation,
  onSend,
  onSent,
}: {
  conversation: ConversationDto;
  onSend: (text: string) => Promise<string | null>;
  onSent: () => void;
}) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [filePreview, setFilePreview] = useState<string | null>(null);
  const [panel, setPanel] = useState<AttachPanel>(null);
  const [products, setProducts] = useState<ShareProduct[]>([]);
  const [productsLoading, setProductsLoading] = useState(false);
  const [productsFailed, setProductsFailed] = useState(false);
  const [productQuery, setProductQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useState("");
  const [confirmProduct, setConfirmProduct] = useState(false);
  const [contactName, setContactName] = useState("");
  const [contactPhone, setContactPhone] = useState("");
  /** Hoja inferior de adjuntos (solo celular): el patrón «+» de las apps de mensajería. */
  const [sheetOpen, setSheetOpen] = useState(false);
  /** Conversación para la que se está grabando: una nota nunca cambia de destinatario. */
  const [voiceFor, setVoiceFor] = useState<string | null>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // La URL del preview de imagen se libera al reemplazar/limpiar el archivo.
  useEffect(() => {
    return () => {
      if (filePreview) URL.revokeObjectURL(filePreview);
    };
  }, [filePreview]);

  useEffect(() => setVoiceFor(null), [conversation.id]);

  const effects = useEffectsOn();
  const [emojiOpen, setEmojiOpen] = useState(false);
  /** Lo escribe donde estaba el cursor; no envía nada. */
  function addEmoji(emoji: string) {
    const at = taRef.current?.selectionStart ?? text.length;
    setText(text.slice(0, at) + emoji + text.slice(taRef.current?.selectionEnd ?? at));
    setEmojiOpen(false);
    setSheetOpen(false);
    requestAnimationFrame(() => { taRef.current?.focus(); taRef.current?.setSelectionRange(at + emoji.length, at + emoji.length); autogrow(); });
  }

  function autogrow() {
    const el = taRef.current;
    if (!el) return;
    const available = window.visualViewport?.height ?? window.innerHeight;
    const max = Math.max(44, Math.min(120, Math.round(available * 0.22)));
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, max)}px`;
  }

  function pickFile(f: File | null) {
    if (filePreview) URL.revokeObjectURL(filePreview);
    setFile(f);
    setFilePreview(f && f.type.startsWith("image/") ? URL.createObjectURL(f) : null);
    setPanel(null);
    setError(null);
  }

  async function apiSend(path: string, init: RequestInit): Promise<string | null> {
    const res = await fetch(path, init);
    if (res.ok) return null;
    const data = (await res.json().catch(() => null)) as { message?: string; error?: { message?: string } } | null;
    return data?.error?.message ?? data?.message ?? `Error ${res.status}`;
  }

  async function loadProducts() {
    setProductsLoading(true);
    setProductsFailed(false);
    const res = await fetch("/api/catalog?limit=500").catch(() => null);
    setProductsLoading(false);
    if (!res?.ok) {
      setProductsFailed(true);
      return;
    }
    const data = (await res.json().catch(() => null)) as { products?: ShareProduct[] } | null;
    setProducts(Array.isArray(data?.products) ? data.products : []);
  }

  async function submitProduct() {
    const product = products.find((item) => item.id === selectedProductId);
    if (!product) return;
    if ((archivedProduct(product) || product.stock === 0) && !confirmProduct) {
      setConfirmProduct(true);
      return;
    }
    setSending(true);
    setError(null);
    setWarning(null);
    const response = await fetch(`/api/catalog/${product.id}/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ conversationId: conversation.id }),
    }).catch(() => null);
    const outcome = await response?.json().catch(() => null) as { warning?: string; error?: { message?: string } } | null;
    setSending(false);
    if (!response?.ok) {
      setError(outcome?.error?.message ?? "No se pudo confirmar el envío. Revisa el hilo antes de reintentar.");
      return;
    }
    setWarning(outcome?.warning ?? null);
    setPanel(null);
    setSelectedProductId("");
    setProductQuery("");
    setConfirmProduct(false);
    onSent();
  }

  async function submit() {
    setError(null);
    setWarning(null);

    if (file) {
      // El adjunto sí espera: sube el archivo y no tiene sentido encolar otro
      // mientras tanto.
      if (sending) return;
      setSending(true);
      const form = new FormData();
      form.set("file", file);
      const caption = text.trim();
      if (caption) form.set("caption", caption);
      const err = await apiSend(
        `/api/conversations/${conversation.id}/messages/media`,
        { method: "POST", body: form }
      );
      setSending(false);
      if (err) {
        setError(err);
        return;
      }
      pickFile(null);
      setText("");
      if (taRef.current) taRef.current.style.height = "auto";
      onSent();
      return;
    }

    const value = text.trim();
    if (!value) return;
    // Aquí NO se espera al servidor. Enviar tarda ~1.5 s (el viaje a Meta) y
    // durante ese rato el renglón siguiente se escribía encima del anterior y
    // salía todo como un solo mensaje. El campo se limpia ya; la burbuja
    // "enviando" del hilo es la que informa el estado real.
    setText("");
    if (taRef.current) taRef.current.style.height = "auto";
    const err = await onSend(value);
    if (err) {
      setError(err);
      // Lo que no salió vuelve al campo. Si ya empezaste a escribir otra cosa
      // se antepone en vez de pisarte: nada se pierde en silencio.
      setText((actual) => (actual ? `${value}\n${actual}` : value));
      taRef.current?.focus();
      setTimeout(autogrow, 0);
    }
  }

  async function sendVoice(note: File): Promise<string | null> {
    const form = new FormData();
    form.set("file", note);
    form.set("voice", "1");
    const err = await apiSend(`/api/conversations/${conversation.id}/messages/media`, { method: "POST", body: form });
    if (!err) onSent();
    return err;
  }

  async function submitContact() {
    if (!contactName.trim() || contactPhone.trim().length < 5) {
      setError("El contacto necesita nombre y teléfono");
      return;
    }
    setSending(true);
    setError(null);
    setWarning(null);
    const err = await apiSend(`/api/conversations/${conversation.id}/messages`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "contacts",
        contacts: [{ name: contactName.trim(), phone: contactPhone.trim() }],
      }),
    });
    setSending(false);
    if (err) {
      setError(err);
      return;
    }
    setPanel(null);
    setContactName("");
    setContactPhone("");
    onSent();
  }

  const canSubmit = file !== null || text.trim().length > 0;
  const canAttach = conversation.channel === "whatsapp" || conversation.channel === "messenger";
  const canRecord = supportsVoiceNotes(conversation.channel);
  const recording = voiceFor === conversation.id;
  const canSendProduct = SEND_PRODUCT_CHANNELS.includes(conversation.channel);
  const isReview = conversation.channel === "google_business";
  const isWebchat = conversation.channel === "webchat";
  const canStructured = !isReview && !isWebchat;
  const selectedProduct = products.find((item) => item.id === selectedProductId) ?? null;
  const needsProductConfirmation = selectedProduct
    ? archivedProduct(selectedProduct) || selectedProduct.stock === 0
    : false;
  const filteredProducts = products.filter((item) =>
    `${item.name} ${item.estado}`.toLowerCase().includes(productQuery.trim().toLowerCase())
  );

  return (
    <div className="border-t bg-background px-2 pb-[calc(0.375rem+env(safe-area-inset-bottom))] pt-1.5 group-data-[keyboard=true]/shell:pb-1.5 sm:px-[18px] sm:pb-3.5 sm:pt-3">
      {file && (
        <div className="mb-2.5 flex items-center gap-2.5 rounded-md border bg-subtle p-2.5">
          {filePreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={filePreview}
              alt={file.name}
              className="h-14 w-14 rounded object-cover"
            />
          ) : (
            <FileText className="h-8 w-8 shrink-0 text-brand" strokeWidth={1.5} />
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{file.name}</p>
            <p className="text-xs text-text-3">
              {formatBytes(file.size)} · el texto de abajo va como pie del adjunto
            </p>
          </div>
          <button
            onClick={() => pickFile(null)}
            aria-label="Quitar adjunto"
              className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {panel === "product" && (
        <div className="mb-2.5 rounded-md border bg-subtle p-2.5">
          <div className="flex items-center gap-2">
            <Search className="h-4 w-4 shrink-0 text-text-3" />
            <input
              aria-label="Buscar producto o propiedad"
              value={productQuery}
              onChange={(e) => setProductQuery(e.target.value)}
              placeholder="Buscar producto o propiedad…"
              className="min-w-0 flex-1 rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
            <button
              onClick={() => { setPanel(null); setConfirmProduct(false); }}
              aria-label="Cerrar selector de productos"
              className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 hover:bg-secondary"
            >
              <X className="h-4 w-4" strokeWidth={1.7} />
            </button>
          </div>
          {productsLoading && (
            <p className="py-3 text-center text-xs text-text-3">Cargando inventario…</p>
          )}
          {productsFailed && (
            <p className="py-3 text-xs text-destructive">
              No se pudo leer el inventario.{" "}
              <button type="button" className="font-semibold underline" onClick={() => void loadProducts()}>
                Reintentar
              </button>
            </p>
          )}
          {!productsLoading && !productsFailed && filteredProducts.length === 0 && (
            <p className="py-3 text-center text-xs text-text-3">No hay productos con ese nombre.</p>
          )}
          <div className="mt-2 max-h-60 space-y-1.5 overflow-y-auto">
            {filteredProducts.map((product) => (
              <button
                key={product.id}
                type="button"
                onClick={() => { setSelectedProductId(product.id); setConfirmProduct(false); }}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg border p-2 text-left transition-colors hover:bg-background",
                  selectedProductId === product.id ? "border-brand bg-background" : "border-border"
                )}
              >
                <span
                  className="h-10 w-10 shrink-0 rounded bg-secondary bg-cover bg-center"
                  style={product.primaryImage ? { backgroundImage: `url(${encodeURI(product.primaryImage.url)})` } : undefined}
                >
                  {!product.primaryImage && <Package className="h-full w-full p-2 text-text-3" />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{product.name}</span>
                  <span className="block text-xs text-text-3">
                    {formatMoneyCents(product.price, product.currency ?? "MXN")} · {product.tipo === "inmueble" ? "Propiedad" : "Producto"}
                  </span>
                </span>
                <span className={cn("shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold", productStatusClass(product))}>
                  {product.estado}
                </span>
                <span className="shrink-0 text-[11px] text-text-2">{productStockLabel(product)}</span>
                {archivedProduct(product) && (
                  <span className="shrink-0 text-[10px] font-semibold text-danger-text">Archivado</span>
                )}
              </button>
            ))}
          </div>
          {selectedProduct && (
            <div className="mt-2 flex flex-wrap items-center gap-2 border-t pt-2">
              {needsProductConfirmation && (
                <p role="status" className="min-w-0 flex-1 text-xs text-text-2">
                  {archivedProduct(selectedProduct)
                    ? "Esta ficha está archivada. Confirma si aún quieres compartirla."
                    : "Este producto está agotado. Confirma si aún quieres compartirlo."}
                </p>
              )}
              {needsProductConfirmation && !confirmProduct ? (
                <button
                  onClick={() => setConfirmProduct(true)}
                  className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-semibold text-brand-fg hover:bg-brand-hover"
                >
                  Revisar envío
                </button>
              ) : (
                <button
                  onClick={() => void submitProduct()}
                  disabled={sending}
                  className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-semibold text-brand-fg hover:bg-brand-hover disabled:opacity-40"
                >
                  {sending ? "Enviando…" : confirmProduct ? "Enviar de todas formas" : "Enviar ficha"}
                </button>
              )}
              {confirmProduct && (
                <button
                  onClick={() => setConfirmProduct(false)}
                  className="min-h-11 rounded px-3 text-sm font-medium text-text-2 hover:bg-secondary"
                >
                  Volver
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {panel === "contact" && (
        <div className="mb-2.5 flex flex-wrap items-end gap-2 rounded-md border bg-subtle p-2.5">
          <label className="min-w-0 flex-1 text-xs text-text-2">
            Nombre
            <input
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
              placeholder="Xavier Pérez"
              className="mt-1 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
          </label>
          <label className="min-w-0 flex-1 text-xs text-text-2">
            Teléfono
            <input
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
              placeholder="+52 462 123 4567"
              className="mt-1 w-full rounded-md border border-border-strong bg-background px-2.5 py-1.5 text-sm outline-none transition-[border-color,box-shadow] focus:border-brand focus:ring-[3px] focus:ring-brand-soft"
            />
          </label>
          <button
            onClick={() => void submitContact()}
            disabled={sending}
            className="rounded-full bg-brand px-3.5 py-1.5 text-sm font-semibold text-brand-fg shadow-sm hover:bg-brand-hover disabled:opacity-40"
          >
            Enviar contacto
          </button>
          <button
            onClick={() => setPanel(null)}
            aria-label="Cancelar"
            className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 hover:bg-secondary"
          >
            <X className="h-4 w-4" strokeWidth={1.7} />
          </button>
        </div>
      )}

      {/* Hoja inferior de adjuntos — solo celular. Mismo patrón que los
          diálogos del CRM: velo + panel pegado al piso con safe-area. */}
      {sheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-overlay sm:hidden"
          onClick={() => setSheetOpen(false)}
        >
          <div
            role="dialog"
            aria-label="Adjuntar"
            className="w-full max-w-md rounded-t-2xl border-t border-border-strong bg-background pb-[calc(0.5rem+env(safe-area-inset-bottom))] pt-2 shadow-pop"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mx-auto mb-2 h-1 w-9 rounded-full bg-border-strong" />
            {effects && <div className="flex justify-center px-2 pb-1"><EmojiRow onPick={addEmoji} /></div>}
            {canAttach && (
              <button
                onClick={() => {
                  setSheetOpen(false);
                  fileRef.current?.click();
                }}
                className="flex w-full min-h-12 items-center gap-3 px-4 text-left text-sm hover:bg-secondary"
              >
                <Paperclip className="h-[18px] w-[18px] text-text-3" strokeWidth={1.7} />
                Archivo (imagen, video, audio, documento)
              </button>
            )}
            {canSendProduct && (
              <button
                onClick={() => {
                  setSheetOpen(false);
                  setPanel("product");
                  void loadProducts();
                }}
                className="flex w-full min-h-12 items-center gap-3 px-4 text-left text-sm hover:bg-secondary"
              >
                <Package className="h-[18px] w-[18px] text-text-3" strokeWidth={1.7} />
                Enviar ficha
              </button>
            )}
            {canStructured && (
              <button
                onClick={() => {
                  setSheetOpen(false);
                  setPanel("contact");
                }}
                className="flex w-full min-h-12 items-center gap-3 px-4 text-left text-sm hover:bg-secondary"
              >
                <UserRound className="h-[18px] w-[18px] text-text-3" strokeWidth={1.7} />
                Contacto
              </button>
            )}
            <button
              onClick={() => setSheetOpen(false)}
              className="mt-1 w-full min-h-12 border-t border-border-strong text-center text-sm font-semibold text-text-2"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {emojiOpen && (
        <div className="mb-2 hidden w-fit rounded-2xl border bg-popover px-1.5 shadow-pop sm:block" onKeyDown={(event) => { if (event.key === "Escape") { setEmojiOpen(false); taRef.current?.focus(); } }}>
          <EmojiRow onPick={addEmoji} />
        </div>
      )}
      {/* La caja de escritura en píldora, como la del mockup de la landing */}
      {recording && (
        <VoiceRecorder
          key={conversation.id}
          channel={conversation.channel}
          onSend={sendVoice}
          onClose={() => setVoiceFor(null)}
        />
      )}
      <div className={cn("flex items-end gap-1 rounded-[21px] border border-border-strong bg-background p-0.5 sm:gap-2 sm:rounded-[23px] sm:py-1.5 sm:pl-2 sm:pr-1.5 shadow-sm transition-[border-color,box-shadow] focus-within:border-brand focus-within:ring-[3px] focus-within:ring-brand-soft", recording && "hidden")}>
        <input
          ref={fileRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            pickFile(e.target.files?.[0] ?? null);
            // Reinicia el input: si no, volver a elegir EL MISMO archivo no
            // dispara `change` (el valor no cambió) y el usuario creía que
            // el adjunto no se había seleccionado.
            e.target.value = "";
          }}
        />
        {/* Celular: un solo «+» que abre la hoja de adjuntos — los tres íconos
            en línea dejaban el campo de texto casi sin ancho. */}
        {(canAttach || canStructured) && (
          <button
            onClick={() => setSheetOpen(true)}
            aria-label="Adjuntar"
            aria-expanded={sheetOpen}
            className="flex h-9 w-10 shrink-0 items-center justify-center rounded text-text-3 transition-colors hover:bg-secondary hover:text-foreground sm:hidden"
          >
            <Plus className="h-5 w-5" strokeWidth={1.7} />
          </button>
        )}
        {/* Tablet y escritorio: los tres accesos directos en línea. */}
        <div className="hidden shrink-0 items-center gap-0.5 sm:flex">
          {/* Con la ficha abierta en una pantalla angosta quitaría lugar para escribir. */}
          {effects && (
            <button
              type="button"
              onClick={() => setEmojiOpen((value) => !value)}
              aria-label="Agregar emoji"
              aria-expanded={emojiOpen}
              title="Agregar emoji"
              className={cn("hidden min-h-11 min-w-11 items-center justify-center rounded text-text-3 transition-colors hover:bg-secondary hover:text-foreground min-[1400px]:flex", emojiOpen && "bg-secondary text-brand")}
            >
              <Smile className="h-[18px] w-[18px]" strokeWidth={1.7} />
            </button>
          )}
          {canAttach && (
            <button
              onClick={() => fileRef.current?.click()}
              aria-label="Adjuntar archivo"
              title="Adjuntar imagen, video, audio o documento"
              className="flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 transition-colors hover:bg-secondary hover:text-foreground"
            >
              <Paperclip className="h-[18px] w-[18px]" strokeWidth={1.7} />
            </button>
          )}
          {canSendProduct && (
            <button
              onClick={() => {
                if (panel === "product") {
                  setPanel(null);
                  return;
                }
                setPanel("product");
                void loadProducts();
              }}
              aria-label="Enviar ficha de producto"
              title="Enviar ficha de producto"
              className={cn(
                "flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 transition-colors hover:bg-secondary hover:text-foreground",
                panel === "product" && "bg-secondary text-brand"
              )}
            >
              <Package className="h-[18px] w-[18px]" strokeWidth={1.7} />
            </button>
          )}
          {canStructured && (
            <button
              onClick={() => setPanel(panel === "contact" ? null : "contact")}
              aria-label="Compartir contacto"
              title="Compartir contacto"
              className={cn(
                "flex min-h-11 min-w-11 items-center justify-center rounded text-text-3 transition-colors hover:bg-secondary hover:text-foreground",
                panel === "contact" && "bg-secondary text-brand"
              )}
            >
              <UserRound className="h-[18px] w-[18px]" strokeWidth={1.7} />
            </button>
          )}
        </div>
        <textarea
          ref={taRef}
          placeholder={
            file
              ? "Pie del adjunto (opcional)…"
              : isReview
                ? "Escribe la respuesta pública del negocio (máx. 4096 caracteres)…"
                : isWebchat
                  ? "Responde en el chat del sitio…"
                  : "Escribe una respuesta…"
          }
          value={text}
          rows={1}
          enterKeyHint="send"
          autoCapitalize="sentences"
          autoCorrect="on"
          spellCheck
          onChange={(e) => {
            setText(e.target.value);
            autogrow();
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              void submit();
            }
          }}
          className="max-h-[120px] min-w-0 flex-1 resize-none self-center bg-transparent py-1 text-sm leading-relaxed outline-none placeholder:text-text-3"
        />
        {/* Sin nada escrito, el botón de enviar es el micrófono. */}
        {canRecord && !canSubmit ? (
        <button
          type="button"
          onClick={() => {
            setPanel(null);
            setError(null);
            setWarning(null);
            setVoiceFor(conversation.id);
          }}
          aria-label="Grabar nota de voz"
          title="Grabar nota de voz"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand text-brand-fg transition-colors hover:bg-brand-hover sm:h-11 sm:w-11"
        >
          <Mic className="h-4 w-4" strokeWidth={1.7} />
        </button>
        ) : (
        <button
          onClick={() => void submit()}
          disabled={sending || !canSubmit}
          aria-label="Enviar"
          className={cn(
            "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand sm:h-11 sm:w-11 text-brand-fg transition-[opacity,background-color] hover:bg-brand-hover",
            (sending || !canSubmit) && "opacity-40"
          )}
        >
          <Send className="h-4 w-4" strokeWidth={1.7} />
        </button>
        )}
      </div>
      {(error || warning) && (
        <div className="mt-1.5 space-y-1">
          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
          {warning && <p role="status" className="text-xs text-warning-text">{warning}</p>}
        </div>
      )}
      {/* En el teléfono cada renglón es conversación que no se ve, y la cabecera
          ya dice «ventana abierta»: el aviso solo se queda si impide o
          condiciona el envío. */}
      <div className={cn(
        "mt-1.5 flex items-center justify-between",
        conversation.windowOpen && !conversation.humanAgentMode && "max-md:hidden"
      )}>
        <span />
        <p className={cn(
          "rounded-full px-2.5 py-1 font-mono text-[10.5px] font-medium tracking-[0.02em]",
          conversation.humanAgentMode || conversation.channel === "google_business" || conversation.channel === "comments" || conversation.channel === "webchat"
            ? "bg-info-tint text-info"
            : conversation.windowRemainingMs > 0 || conversation.windowOpen
              ? "bg-success-tint text-success-text"
              : "bg-danger-tint text-danger-text"
        )}>
          {conversation.humanAgentMode
            ? "Fuera de 24 h · respuesta con etiqueta de agente humano"
            : conversation.windowRemainingMs > 0
              ? `Ventana abierta · quedan ${formatRemaining(conversation.windowRemainingMs)}`
              : conversation.channel === "google_business" || conversation.channel === "comments"
                ? "Respuesta pública · sin ventana de mensajería"
                : conversation.channel === "webchat"
                  ? "Chat del sitio · sin ventana de mensajería"
                  : conversation.windowOpen
                  ? "Ventana abierta"
                  : conversation.channel === "tiktok"
                    ? "Ventana de TikTok cerrada · se requieren mensajes recientes del cliente"
                    : conversation.channel === "whatsapp"
                      ? "Ventana de WhatsApp cerrada · espera un nuevo mensaje del cliente"
                      : "Ventana cerrada · el envío depende de las reglas de la plataforma"}
        </p>
      </div>
    </div>
  );
}
