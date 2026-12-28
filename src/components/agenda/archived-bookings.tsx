"use client";

import { useCallback, useEffect, useState } from "react";
import { Archive, ChevronDown } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { STATUS_BADGE, STATUS_LABEL } from "@/components/agenda/labels";
import type { BookingDto } from "@/lib/agenda/dto";
import { cn } from "@/lib/utils";

/** Citas que ya tienen resultado. Se leen al abrir la sección; `version` cambia cuando algo se guardó. */
export function ArchivedBookings({ version, matches, onOpen }: {
  version: number;
  matches: (booking: BookingDto) => boolean;
  onOpen: (booking: BookingDto) => void;
}) {
  const [open, setOpen] = useState(false);
  const [bookings, setBookings] = useState<BookingDto[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    setFailed(false);
    const response = await fetch("/api/bookings?archived=1").catch(() => null);
    const data = response?.ok ? (await response.json().catch(() => null)) as { bookings?: BookingDto[] } | null : null;
    if (data?.bookings) setBookings(data.bookings);
    else setFailed(true);
  }, []);
  useEffect(() => { if (open) void load(); }, [open, version, load]);

  const shown = (bookings ?? []).filter(matches);
  return (
    <section data-archived-bookings className="rounded-[16px] border bg-card">
      <button type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)} className="flex min-h-12 w-full items-center gap-2 px-3.5 text-left font-semibold">
        <Archive className="h-4 w-4 text-text-2" aria-hidden />
        <span className="flex-1">Citas archivadas</span>
        <ChevronDown className={cn("h-4 w-4 text-text-2 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div className="border-t px-3.5 py-2">
          {failed ? (
            <div className="flex items-center justify-between gap-3 py-2 text-sm">No se pudieron leer.<Button size="sm" variant="outline" onClick={() => void load()}>Reintentar</Button></div>
          ) : bookings === null ? (
            <p role="status" className="py-2 text-sm text-text-2">Cargando citas archivadas…</p>
          ) : shown.length === 0 ? (
            <p className="py-2 text-sm text-text-2">{bookings.length ? "Ninguna coincide con la búsqueda." : "Aquí quedan las citas cuando dices en qué terminaron."}</p>
          ) : (
            <ul className="divide-y">
              {shown.map((booking) => (
                <li key={booking.id}>
                  <button type="button" onClick={() => onOpen(booking)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left">
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold leading-snug">{booking.title ?? booking.contact?.name ?? "Cita"}</span>
                      <span className="block text-sm text-text-2">{booking.date}, {booking.time}</span>
                    </span>
                    <Badge variant={STATUS_BADGE[booking.status]}>{STATUS_LABEL[booking.status]}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
