"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { LoadError } from "@/components/load-error";
import { AddButton } from "@/components/ui/add-button";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InlineField } from "@/components/ui/inline-field";
import { Input } from "@/components/ui/input";
import { confirmAction } from "@/components/ui/confirm";
import { SUPPLIER_CATEGORY_MAX, type SupplierCategory } from "@/lib/supplier-categories";
import { Loading } from "@/components/ui/loading";

const API = "/api/suppliers/categories";

/** Categorías de proveedores: cuáles hay, en qué orden y cómo se llaman. Cada cambio se guarda solo. */
export function SupplierCategoriesClient() {
  const [categories, setCategories] = useState<SupplierCategory[] | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const call = useCallback(async (next?: SupplierCategory[]): Promise<string | null> => {
    const response = await fetch(API, next ? { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ categories: next }) } : { cache: "no-store" }).catch(() => null);
    const data = await response?.json().catch(() => null) as { categories?: SupplierCategory[]; error?: { message?: string } } | null;
    if (!response?.ok || !data?.categories) return data?.error?.message ?? "No se guardó. Revisa tu conexión e intenta de nuevo.";
    setCategories(data.categories);
    return null;
  }, []);
  useEffect(() => { void call().then((problem) => setError(problem ?? "")); }, [call]);

  if (!categories) return error ? <LoadError message={error} onRetry={() => void call().then((problem) => setError(problem ?? ""))} /> : <Loading kind="form" rows={4} label="Cargando…" />;
  const visible = categories.filter((item) => !item.hidden);
  const hidden = categories.filter((item) => item.hidden);
  async function save(next: SupplierCategory[]): Promise<boolean> {
    setBusy(true);
    const problem = await call(next);
    setBusy(false);
    setError(problem ?? "");
    return !problem;
  }

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const label = draft.trim();
    if (!label) return;
    // Volver a agregar una que se quitó la recupera, con los proveedores que la tenían.
    const back = hidden.find((item) => item.label.toLocaleLowerCase("es-MX") === label.toLocaleLowerCase("es-MX"));
    const entry = back ? { value: back.value, label } : { value: `cat-${crypto.randomUUID().slice(0, 12)}`, label };
    if (await save([...visible, entry, ...hidden.filter((item) => item !== back)])) setDraft("");
  }
  async function remove(category: SupplierCategory) {
    if (!(await confirmAction({ title: `¿Quitar «${category.label}»?`, description: "Ya no se podrá elegir. Los proveedores que la tienen la conservan hasta que la cambies.", confirmLabel: "Quitar", tone: "danger" }))) return;
    await save([...visible.filter((item) => item !== category), ...hidden, { ...category, hidden: true }]);
  }
  const move = (from: number, to: number) => {
    const next = [...visible];
    next.splice(to, 0, next.splice(from, 1)[0]!);
    void save([...next, ...hidden]);
  };

  return (
    <Card className="max-w-2xl" data-supplier-categories>
      <CardHeader>
        <CardTitle className="text-lg font-bold">Categorías de proveedores <span className="font-normal text-text-2">{visible.length} de {SUPPLIER_CATEGORY_MAX}</span></CardTitle>
        <p className="text-sm text-text-2">Toca un nombre para cambiarlo. Se guarda solo.</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">{error}</p>}
        <ul className="divide-y rounded-lg border">
          {visible.map((category, index) => (
            <li key={category.value} className="flex items-center gap-1 py-1 pl-3 pr-1">
              <InlineField className="flex-1" label={`Categoría ${category.label}`} hideLabel value={category.label} required limit={50} valueClassName="font-semibold" onSave={async (label) => {
                const problem = await call([...visible.map((item) => (item === category ? { ...item, label } : item)), ...hidden]);
                if (problem) throw new Error(problem);
              }} />
              <Button size="icon" variant="ghost" className="h-11 w-9" disabled={busy || index === 0} aria-label={`Subir ${category.label}`} onClick={() => move(index, index - 1)}><ArrowUp className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-11 w-9" disabled={busy || index === visible.length - 1} aria-label={`Bajar ${category.label}`} onClick={() => move(index, index + 1)}><ArrowDown className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-11 w-9 text-danger-text" disabled={busy} aria-label={`Quitar ${category.label}`} onClick={() => void remove(category)}><Trash2 className="h-4 w-4" /></Button>
            </li>
          ))}
          {visible.length === 0 && <li className="p-3 text-sm text-text-2">Sin categorías. Agrega la primera.</li>}
        </ul>
        <form onSubmit={add} className="flex gap-2">
          <Input className="h-11" aria-label="Nombre de la categoría" placeholder="Ej. Imprenta" maxLength={50} value={draft} disabled={visible.length >= SUPPLIER_CATEGORY_MAX} onChange={(event) => setDraft(event.target.value)} />
          <AddButton type="submit" className="h-11 shrink-0" disabled={busy || !draft.trim()}>Agregar categoría</AddButton>
        </form>
      </CardContent>
    </Card>
  );
}
