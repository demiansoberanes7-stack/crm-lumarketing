"use client";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
export type ContactPickerOption = { id: string; name: string | null; phone?: string | null; assignedUserId?: string | null };
export function ContactPicker({ value, onChange, selectedContact, label = "Contacto asociado" }: { value: string | null; onChange: (id: string | null, contact?: ContactPickerOption) => void; selectedContact?: ContactPickerOption | null; label?: string }) {
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<ContactPickerOption[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const q = query.trim();
    const abort = new AbortController();
    if (q.length >= 2) setContacts([]);
    setError("");
    setLoading(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ limit: q.length >= 2 ? "20" : "200" });
      if (q.length >= 2) params.set("q", q);
      void fetch(`/api/contacts?${params}`, { signal: abort.signal })
        .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
        .then((data: { contacts?: ContactPickerOption[] }) => {
          if (!abort.signal.aborted) setContacts(Array.isArray(data.contacts) ? data.contacts : []);
        })
        .catch(() => { if (!abort.signal.aborted) setError("No se pudieron cargar los contactos"); })
        .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    }, q.length >= 2 ? 250 : 0);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query]);
  return <div className="space-y-2"><label className="text-sm font-medium" htmlFor="contact-search">{label}</label>
    <Input id="contact-search" placeholder="Buscar contacto por nombre o teléfono" value={query} onChange={(e) => setQuery(e.target.value)} />
    <select aria-label={label} className="w-full rounded border bg-background p-2 text-sm" value={value ?? ""} onChange={(e) => {
      const id = e.target.value || null;
      onChange(id, id ? contacts.find((contact) => contact.id === id) : undefined);
    }}>
      <option value="">Sin contacto</option>
      {value && !contacts.some((c) => c.id === value) && <option value={value}>{selectedContact?.name ?? "Contacto actual"}{selectedContact?.phone ? ` · ${selectedContact.phone}` : ""}</option>}
      {loading && <option disabled>Cargando contactos…</option>}
      {contacts.map((c) => <option key={c.id} value={c.id}>{c.name ?? "Sin nombre"} · {c.phone ?? "Sin teléfono"}</option>)}
      {!loading && query.trim().length >= 2 && contacts.length === 0 && <option disabled>Sin resultados</option>}
    </select>{error && <p role="alert">{error}</p>}
  </div>;
}
