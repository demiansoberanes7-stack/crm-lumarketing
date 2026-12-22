"use client";
import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";
export type ContactPickerOption = { id: string; name: string | null; phone?: string | null; assignedUserId?: string | null };
export function ContactPicker({ value, onChange, selectedContact }: { value: string | null; onChange: (id: string | null, contact?: ContactPickerOption) => void; selectedContact?: ContactPickerOption | null }) {
  const [query, setQuery] = useState("");
  const [contacts, setContacts] = useState<ContactPickerOption[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setContacts([]);
      setError("");
      return;
    }
    const abort = new AbortController();
    setContacts([]);
    setError("");
    const timer = setTimeout(() => {
      void fetch(`/api/contacts?q=${encodeURIComponent(q)}&limit=20`, { signal: abort.signal })
        .then((r) => { if (!r.ok) throw new Error(); return r.json(); })
        .then((data) => { if (!abort.signal.aborted) setContacts(data.contacts); })
        .catch(() => { if (!abort.signal.aborted) setError("No se pudieron cargar los contactos"); });
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [query]);
  return <div className="space-y-2"><label className="text-sm font-medium" htmlFor="contact-search">Contacto asociado</label>
    <Input id="contact-search" placeholder="Buscar contacto por nombre o teléfono" value={query} onChange={(e) => setQuery(e.target.value)} />
    <select aria-label="Contacto asociado" className="w-full rounded border bg-background p-2 text-sm" value={value ?? ""} onChange={(e) => {
      const id = e.target.value || null;
      onChange(id, id ? contacts.find((contact) => contact.id === id) : undefined);
    }}>
      <option value="">Sin contacto</option>
      {value && !contacts.some((c) => c.id === value) && <option value={value}>{selectedContact?.name ?? "Contacto actual"}{selectedContact?.phone ? ` · ${selectedContact.phone}` : ""}</option>}
      {contacts.map((c) => <option key={c.id} value={c.id}>{c.name ?? "Sin nombre"} · {c.phone ?? "Sin teléfono"}</option>)}
    </select>{error && <p role="alert">{error}</p>}
  </div>;
}
