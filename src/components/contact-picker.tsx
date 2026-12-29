"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";
import { Check, Plus, X } from "lucide-react";
import { GUIDE_LEAVE, GUIDE_NEXT } from "@/components/form-guide";
import { Input } from "@/components/ui/input";
import { isSupplierId } from "@/lib/party";
import { cn } from "@/lib/utils";
import { QuickContactForm, type CreatedContact } from "./quick-contact-form";

export type ContactKind = "cliente" | "prospecto" | "proveedor";
export type ContactPickerOption = {
  id: string;
  name: string | null;
  phone?: string | null;
  assignedUserId?: string | null;
  kind?: ContactKind;
};

/** Texto fijo: las etiquetas renombrables (Exclusiva, Venta…) son otra cosa. */
export const CONTACT_KIND_LABELS: Record<ContactKind, string> = {
  cliente: "Cliente",
  prospecto: "Prospecto",
  proveedor: "Proveedor",
};
const ALL_KINDS: ContactKind[] = ["cliente", "prospecto", "proveedor"];
/** Para registros que solo admiten contactos (ventas, cotizaciones, ofertas). */
export const PEOPLE_KINDS: ContactKind[] = ["cliente", "prospecto"];

type ContactRow = { id: string; name: string | null; phone: string | null; assignedUserId?: string | null; estado?: string };
type SupplierRow = { id: string; name: string; phone: string | null };

const fromContact = (row: ContactRow): ContactPickerOption => ({
  id: row.id, name: row.name, phone: row.phone, assignedUserId: row.assignedUserId ?? null,
  kind: row.estado === "cliente" ? "cliente" : "prospecto",
});
const fromSupplier = (row: SupplierRow): ContactPickerOption => ({ id: row.id, name: row.name, phone: row.phone, kind: "proveedor" });

async function getJson<T>(url: string, signal: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(String(res.status));
  return res.json() as Promise<T>;
}

/** Contactos y proveedores que casan con lo tecleado, y si se pueden dar de alta proveedores. */
function useDirectory(query: string, kinds: ContactKind[], active: boolean) {
  const [options, setOptions] = useState<ContactPickerOption[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const [canAddSupplier, setCanAddSupplier] = useState(false);
  const people = kinds.some((kind) => kind !== "proveedor");
  const suppliers = kinds.includes("proveedor");

  useEffect(() => {
    if (!active) return;
    const abort = new AbortController();
    const q = query.trim();
    setStatus("loading");
    const timer = setTimeout(async () => {
      const params = new URLSearchParams({ by: "name", limit: "20", ...(q ? { q } : {}) });
      const [contacts, providers] = await Promise.allSettled([
        people ? getJson<{ contacts?: ContactRow[] }>(`/api/contacts?${params}`, abort.signal) : { contacts: [] },
        suppliers ? getJson<{ suppliers?: SupplierRow[]; canManage?: boolean }>(`/api/suppliers?${params}`, abort.signal) : { suppliers: [] },
      ]);
      if (abort.signal.aborted) return;
      const found: ContactPickerOption[] = [];
      if (contacts.status === "fulfilled") found.push(...(contacts.value.contacts ?? []).map(fromContact));
      if (providers.status === "fulfilled") {
        found.push(...(providers.value.suppliers ?? []).slice(0, 20).map(fromSupplier));
        if ("canManage" in providers.value) setCanAddSupplier(Boolean(providers.value.canManage));
      }
      setOptions(found);
      // Media lista sirve; solo es un fallo si no llegó nada de lo que se pidió.
      setStatus(found.length === 0 && (contacts.status === "rejected" || providers.status === "rejected") ? "failed" : "ready");
    }, q ? 200 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query, people, suppliers, active]);

  return { options, status, canAddSupplier };
}

function Combobox({ id, label, text, onText, onPick, onClear, selectedId, kinds, defaultKind, pipeline, placeholder, hint, disabled, inputClassName }: {
  id: string;
  label: string;
  text: string;
  onText: (text: string) => void;
  onPick: (option: ContactPickerOption) => void;
  onClear?: () => void;
  selectedId?: string | null;
  kinds: ContactKind[];
  defaultKind?: ContactKind;
  pipeline?: string;
  placeholder: string;
  hint?: string;
  disabled?: boolean;
  inputClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [highlight, setHighlight] = useState(-1);
  const root = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  // Con alguien elegido se ofrece la lista completa: el texto es su nombre, no una búsqueda.
  const query = selectedId ? "" : text;
  const { options, status, canAddSupplier } = useDirectory(query, kinds, open || adding);
  const addable = kinds.filter((kind) => kind !== "proveedor" || canAddSupplier);

  // Se cierra con `click` y no con `mousedown`: la lista ocupa lugar en el
  // formulario, y quitarla a medio clic movería el botón que se estaba tocando.
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("click", close, true);
    return () => document.removeEventListener("click", close, true);
  }, [open]);

  // Al pasar al campo siguiente la lista se guarda antes de moverse: si no, estorba arriba.
  useEffect(() => {
    const node = root.current;
    if (!open || !node) return;
    const leave = () => flushSync(() => setOpen(false));
    node.addEventListener(GUIDE_LEAVE, leave);
    return () => node.removeEventListener(GUIDE_LEAVE, leave);
  }, [open]);

  useEffect(() => { setHighlight(-1); }, [query, options]);
  useEffect(() => {
    if (highlight >= 0) list.current?.children[highlight]?.scrollIntoView({ block: "nearest" });
  }, [highlight]);

  function pick(option: ContactPickerOption) {
    onPick(option);
    setOpen(false);
    setAdding(false);
    // Contestado: en el teléfono el formulario sigue solo, cuando la lista ya se guardó.
    window.setTimeout(() => root.current?.dispatchEvent(new CustomEvent(GUIDE_NEXT, { bubbles: true })), 0);
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setOpen(true);
      if (options.length) setHighlight((current) => event.key === "ArrowDown"
        ? (current + 1) % options.length
        : current <= 0 ? options.length - 1 : current - 1);
    } else if (event.key === "Enter" && open) {
      // Enter elige de la lista; nunca manda el formulario a medio buscar.
      event.preventDefault();
      const option = options[highlight] ?? (options.length === 1 && query.trim() ? options[0] : undefined);
      if (option && status === "ready") pick(option);
    } else if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
    } else if (event.key === "Tab") {
      setOpen(false);
    }
  }

  if (adding) {
    return (
      <QuickContactForm
        initial={query}
        kinds={addable}
        defaultKind={defaultKind}
        pipeline={pipeline}
        onCancel={() => { setAdding(false); }}
        onCreated={(created: CreatedContact) => pick(created)}
      />
    );
  }

  const listId = `${id}-list`;
  return (
    <div ref={root} data-contact-picker>
      <div className="relative">
        <Input
          ref={input}
          id={id}
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && highlight >= 0 ? `${id}-${highlight}` : undefined}
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          className={cn("text-base sm:text-sm", inputClassName, onClear && "pr-11")}
          placeholder={placeholder}
          value={text}
          onFocus={(event) => { if (selectedId) event.target.select(); }}
          onClick={() => setOpen(true)}
          onChange={(event) => { onText(event.target.value); setOpen(true); }}
          onKeyDown={onKeyDown}
        />
        {onClear && text && !disabled && (
          <button
            type="button"
            aria-label={`Quitar ${label.toLowerCase()}`}
            onClick={() => { onClear(); setOpen(true); input.current?.focus(); }}
            className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-text-2 hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      {open && (
        <div className="mt-1 overflow-hidden rounded-lg border border-border-strong bg-card shadow-pop">
          <ul ref={list} id={listId} role="listbox" aria-label={label} className="max-h-60 overflow-y-auto overscroll-contain">
            {options.map((option, index) => (
              <li
                key={option.id}
                id={`${id}-${index}`}
                role="option"
                aria-selected={option.id === selectedId}
                onClick={() => pick(option)}
                onMouseEnter={() => setHighlight(index)}
                className={cn("flex min-h-11 cursor-pointer items-center gap-2 px-3 py-2 text-sm", index === highlight && "bg-accent")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{option.name || "Sin nombre"}</span>
                  {option.phone && <span className="block truncate text-xs text-text-2">{option.phone}</span>}
                </span>
                {option.id === selectedId && <Check className="h-4 w-4 shrink-0" aria-hidden />}
                {option.kind && <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 text-xs text-text-2">{CONTACT_KIND_LABELS[option.kind]}</span>}
              </li>
            ))}
          </ul>
          {options.length === 0 && (
            <p role="status" className="px-3 py-3 text-sm text-text-2">
              {status === "loading" ? "Buscando…" : status === "failed" ? "No se pudo cargar la lista. Revisa tu conexión." : query.trim() ? `Nadie se llama «${query.trim()}».` : "Todavía no hay nadie registrado."}
            </p>
          )}
          {addable.length > 0 && (
            <button
              type="button"
              data-contact-add
              onClick={() => { setOpen(false); setAdding(true); }}
              className="flex min-h-11 w-full items-center gap-2 border-t px-3 py-2 text-left text-sm font-semibold hover:bg-accent"
            >
              <Plus className="h-4 w-4 shrink-0" aria-hidden />
              <span className="min-w-0 truncate">{query.trim() ? `Agregar «${query.trim()}»` : "Agregar nuevo"}</span>
            </button>
          )}
        </div>
      )}
      {hint && !open && <p role="status" className="mt-1 text-xs text-warning-text">{hint}</p>}
    </div>
  );
}

/**
 * El campo «¿con quién?» de todos los formularios: al escribir despliega los
 * nombres que coinciden y, si no está, permite darlo de alta sin salir.
 *
 * `value` es el id de un contacto o de un proveedor; para guardarlo usa
 * `partyFields(id)` de `lib/party`. Pasa `kinds={PEOPLE_KINDS}`
 * donde el registro solo admite contactos.
 *
 * No lo envuelvas en un `<label>`: ya trae el suyo.
 */
export function ContactPicker({ value, onChange, selectedContact, label = "Contacto asociado", kinds = ALL_KINDS, defaultKind, pipeline, disabled }: {
  value: string | null;
  onChange: (id: string | null, contact?: ContactPickerOption) => void;
  selectedContact?: ContactPickerOption | null;
  label?: string;
  kinds?: ContactKind[];
  defaultKind?: ContactKind;
  /** «Agregar venta»: el alta no abre oportunidad porque el propio formulario la crea en este pipeline. */
  pipeline?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<ContactPickerOption | null>(selectedContact ?? null);
  const known = value === null ? null : [picked, selectedContact].find((option) => option?.id === value) ?? null;

  // Formularios de edición que solo conocen el id: se pregunta el nombre.
  useEffect(() => {
    if (!value || known) return;
    const abort = new AbortController();
    const load = isSupplierId(value)
      ? getJson<{ supplier: SupplierRow }>(`/api/suppliers/${encodeURIComponent(value)}`, abort.signal).then((data) => fromSupplier(data.supplier))
      : getJson<{ contacts?: ContactRow[] }>(`/api/contacts?contactId=${encodeURIComponent(value)}&limit=1`, abort.signal)
          .then((data) => data.contacts?.[0] ? fromContact(data.contacts[0]) : null);
    void load.then((option) => { if (option && !abort.signal.aborted) setPicked(option); }).catch(() => undefined);
    return () => abort.abort();
  }, [value, known]);

  return (
    <div className="space-y-1.5">
      <label className="text-sm font-medium" htmlFor={id}>{label}</label>
      <Combobox
        id={id}
        label={label}
        text={value ? known?.name || (known ? "Sin nombre" : "Contacto actual") : text}
        onText={(next) => { if (value) onChange(null); setText(next); }}
        onPick={(option) => { setPicked(option); setText(""); onChange(option.id, option); }}
        onClear={() => { setText(""); if (value) onChange(null); }}
        selectedId={value}
        kinds={kinds}
        defaultKind={defaultKind}
        pipeline={pipeline}
        disabled={disabled}
        placeholder="Escribe un nombre o teléfono"
        hint={!value && text.trim() ? "Aún no eliges a nadie: toca un nombre de la lista o agrégalo." : undefined}
      />
    </div>
  );
}

/**
 * Lo mismo para campos que guardan un nombre escrito (a quién se le debe, quién
 * cobró un gasto): sugiere y da de alta, pero acepta cualquier texto.
 */
export function ContactNameField({ id, label, value, onChange, placeholder, inputClassName, defaultKind = "proveedor" }: {
  id: string;
  label: string;
  value: string;
  onChange: (name: string) => void;
  placeholder: string;
  inputClassName?: string;
  defaultKind?: ContactKind;
}) {
  return (
    <Combobox
      id={id}
      label={label}
      text={value}
      onText={onChange}
      onPick={(option) => onChange(option.name ?? "")}
      kinds={ALL_KINDS}
      defaultKind={defaultKind}
      placeholder={placeholder}
      inputClassName={inputClassName}
    />
  );
}
