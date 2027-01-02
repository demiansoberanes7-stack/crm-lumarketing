"use client";

import { StreakFlame } from "@/components/effects/parts";
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarDays, ChevronRight, CircleDollarSign, ListTodo, MessagesSquare } from "lucide-react";
import { dayLabel, daysUntil, type PendingItem } from "@/lib/inicio-pending";
import { formatMoneyCents } from "@/lib/money";

const ICONS = { chat: MessagesSquare, cita: CalendarDays, tarea: ListTodo, cobro: CircleDollarSign } as const;

function describe(item: PendingItem, now: Date): { title: string; note: string } {
  const time = item.at ? new Date(item.at).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }) : "";
  const day = item.at ? dayLabel(daysUntil(item.at, now)) : "";
  const join = (...parts: string[]) => parts.filter(Boolean).join(" · ");
  if (item.kind === "chat") return { title: `Contestar a ${item.title}`, note: item.detail };
  if (item.kind === "cita") return { title: item.title, note: join(`Hoy, ${time}`, item.detail) };
  if (item.kind === "tarea") return { title: item.title, note: day === "hoy" ? "Para hoy" : `Venció ${day}` };
  return { title: `Cobrar a ${item.title}`, note: join(`Venció ${day}`, item.detail) };
}

/** Lo que toca hoy, antes del asistente. Si no hay nada o no cargó, no estorba. */
export function PendingList() {
  const [items, setItems] = useState<PendingItem[] | null>(null);
  const [streak, setStreak] = useState(0);
  const [all, setAll] = useState(false);

  useEffect(() => {
    const load = async () => {
      const res = await fetch("/api/inicio/pendientes").catch(() => null);
      const data = res?.ok ? ((await res.json().catch(() => null)) as { items?: PendingItem[]; streak?: number } | null) : null;
      if (Array.isArray(data?.items)) setItems(data.items);
      setStreak(data?.streak ?? 0);
    };
    void load();
    const refresh = () => void load();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, []);

  if (!items) return null;
  if (!items.length) return <><StreakFlame days={streak} /><p data-pending-empty className="mb-6 text-sm text-text-2">No tienes pendientes para hoy.</p></>;
  const now = new Date();
  const shown = all ? items : items.slice(0, 6);
  return (
    <section data-pending className="mb-6 w-full max-w-3xl text-left">
      <StreakFlame days={streak} />
      <h2 className="mb-2 text-sm font-semibold">Para hoy <span className="font-medium text-text-2">{items.length}</span></h2>
      <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-xs">
        {shown.map((item) => {
          const Icon = ICONS[item.kind];
          const { title, note } = describe(item, now);
          return (
            <li key={`${item.kind}-${item.id}`}>
              <Link href={item.href} className="flex min-h-16 items-center gap-3 px-4 py-3 transition-colors hover:bg-bg-hover">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-subtle text-text-2"><Icon className="h-5 w-5" strokeWidth={1.8} aria-hidden /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{title}</span>
                  {note && <span className="block truncate text-[13px] text-text-2">{note}</span>}
                </span>
                {item.cents !== null && <span className="shrink-0 text-sm font-semibold tabular-nums">{formatMoneyCents(item.cents, item.currency ?? "MXN")}</span>}
                <ChevronRight className="h-4 w-4 shrink-0 text-text-3" aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
      {items.length > shown.length && <button type="button" className="mt-1 min-h-11 px-1 text-sm font-medium text-text-2 underline" onClick={() => setAll(true)}>Ver los {items.length}</button>}
    </section>
  );
}
