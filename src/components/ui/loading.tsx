import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/**
 * Figura de lo que viene mientras llega. Aparece tras un instante: si la
 * respuesta es rápida no se ve nada parpadear. El texto es para lectores de pantalla.
 */
export function Loading({ kind = "list", rows = 6, label = "Cargando…", className }: { kind?: "list" | "cards" | "board" | "form" | "chat"; rows?: number; label?: string; className?: string }) {
  const many = Array.from({ length: rows }, (_, index) => index);
  return (
    <div role="status" aria-live="polite" className={cn("loading-in", className)}>
      <span className="sr-only">{label}</span>
      {kind === "list" && <div className="divide-y overflow-hidden rounded-xl border bg-card">{many.map((row) => <Row key={row} />)}</div>}
      {kind === "chat" && <div>{many.map((row) => <Row key={row} />)}</div>}
      {kind === "cards" && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{many.map((row) => (
          <div key={row} className="overflow-hidden rounded-xl border bg-card"><Skeleton className="h-40 rounded-none" /><div className="space-y-2 p-4"><Skeleton className="h-4 w-3/4" /><Skeleton className="h-3 w-1/2" /><Skeleton className="h-3 w-2/3" /></div></div>
        ))}</div>
      )}
      {kind === "board" && (
        <div className="flex gap-3 overflow-hidden">{[3, 2, 3, 1, 2].map((cards, column) => (
          <div key={column} className="w-72 shrink-0 space-y-2 rounded-xl border bg-card p-3"><Skeleton className="h-4 w-1/2" />{Array.from({ length: cards }, (_, card) => <Skeleton key={card} className="h-24" />)}</div>
        ))}</div>
      )}
      {kind === "form" && <div className="space-y-4 rounded-xl border bg-card p-4">{many.map((row) => <div key={row} className="space-y-1.5"><Skeleton className="h-3 w-24" /><Skeleton className="h-10" /></div>)}</div>}
    </div>
  );
}
const Row = () => (
  <div className="flex min-h-16 items-center gap-3 px-4 py-3">
    <Skeleton className="h-9 w-9 shrink-0 rounded-full" />
    <div className="min-w-0 flex-1 space-y-2"><Skeleton className="h-3.5 w-2/5" /><Skeleton className="h-3 w-3/5" /></div>
    <Skeleton className="h-3 w-14 shrink-0" />
  </div>
);
