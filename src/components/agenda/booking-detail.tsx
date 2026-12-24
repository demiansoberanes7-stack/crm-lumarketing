"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EditableField } from "@/components/ui/editable-field";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { ChevronDown, MessageCircle, Pencil, Trash2, X } from "lucide-react";
import { zonedInputToUtc } from "@/lib/caltodo";
import { webHref } from "@/lib/safe-url";
import { formatPhone } from "@/lib/utils";
import { whatsappLink } from "@/lib/whatsapp-link";
import { hhmm } from "@/lib/agenda/view-model";
import { STATUS_LABEL } from "@/components/agenda/labels";
import type { BookingDto, SlotDto } from "@/lib/agenda/dto";
import { ContactPicker } from "@/components/contact-picker";
import { partyFields } from "@/lib/party";
import { MemberPicker } from "@/components/member-picker";
import { confirmAction } from "@/components/ui/confirm";

/**
 * El panel de una cita: cada dato se lee y se corrige en el mismo renglón.
 *
 * Las operaciones pasan por las acciones del contenedor: `onAct` para el PATCH
 * de edición/estado y `onDelete` para retirar la cita. El contenedor refresca
 * agenda y disponibilidad después de cada operación.
 */

const STATUS_BADGE: Record<BookingDto["status"], "default" | "success" | "warning" | "secondary"> =
  {
    agendada: "default",
    realizada: "success",
    no_show: "warning",
    cancelada: "secondary",
  };

export function BookingDetail({
  booking,
  timezone,
  slots,
  busy,
  error,
  onAct,
  onDelete,
  onClose,
}: {
  booking: BookingDto;
  timezone: string;
  slots: SlotDto[];
  busy: boolean;
  error: string | null;
  onAct: (body: Record<string, unknown>) => Promise<boolean>;
  onDelete: () => Promise<boolean>;
  onClose: () => void;
}) {
  const isBlock = booking.kind === "block";
  const chatLink = whatsappLink(booking.contact?.phone ?? "");
  const maxDuration = isBlock ? 1440 : 600;
  const [rescheduling, setRescheduling] = useState(false);
  const [customDay, setCustomDay] = useState("");
  const [customStart, setCustomStart] = useState("");
  const [moveError, setMoveError] = useState<string | null>(null);

  // Se ofrecen TODOS los huecos del rango visible, no solo los de otro día: el
  // que ya no esté libre lo dirá el servidor, y ese mensaje es más útil que un
  // filtrado hecho aquí con la zona del navegador.
  const nearSlots = slots.filter((s) => s.startUtc !== booking.scheduledAtUtc);

  // Solo viaja el dato que se tocó: corregir una nota jamás debe re-validar el
  // hueco ni pisar lo que otra persona cambió mientras tanto.
  const update = (fields: Record<string, unknown>) => onAct({ action: "update", ...fields });

  async function moveUtc(startUtc: string) {
    setMoveError(null);
    if (await onAct({ action: "reschedule", startUtc })) setRescheduling(false);
  }

  // La hora se lee en la ZONA DEL CALENDARIO, igual que en el alta: si se
  // interpretara con la del navegador, la cita llegaría corrida.
  async function moveCustom() {
    if (!customDay || !customStart) return;
    const when = zonedInputToUtc(`${customDay}T${customStart}`, timezone);
    if (!when) {
      setMoveError("Esa fecha y hora no se pueden interpretar.");
      return;
    }
    await moveUtc(when.toISOString());
  }

  return (
    <aside className="space-y-4 p-4 sm:p-5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          {isBlock ? (
            <h3 className="break-words text-base font-semibold">{booking.title ?? "Bloqueo"}</h3>
          ) : (
            <EditableField
              label="Motivo"
              hideLabel
              value={booking.title ?? ""}
              display={<h3 className="text-base font-semibold leading-snug">{booking.title ?? "Cita"}</h3>}
              disabled={busy}
              error={error}
              onSave={(title) => update({ title: title.trim() || null })}
            >
              {(draft, setDraft) => (
                <Textarea aria-label="Motivo" rows={2} maxLength={255} value={draft} onChange={(e) => setDraft(e.target.value)} />
              )}
            </EditableField>
          )}
        </div>
        <Button size="icon" variant="ghost" onClick={onClose} aria-label="Cerrar">
          <X className="h-4 w-4" />
        </Button>
      </div>
      {error && <p role="alert" className="rounded-lg bg-danger-tint px-3 py-2 text-sm text-danger-text">{error}</p>}

      <div className="flex flex-wrap gap-1">
        <Badge variant={STATUS_BADGE[booking.status]}>
          {STATUS_LABEL[booking.status]}
        </Badge>
        {isBlock ? (
          <Badge variant="secondary">Bloqueo</Badge>
        ) : (
          <Badge variant="secondary">
            {booking.source === "ai"
              ? "Agendó la IA"
              : booking.source === "google"
                ? "Google Calendar"
                : "Manual"}
          </Badge>
        )}
        {booking.isTest && <Badge variant="secondary">Prueba</Badge>}
        {booking.linkPending && booking.status !== "cancelada" && (
          <Badge variant="warning">Sin enlace</Badge>
        )}
      </div>

      <div className="space-y-3 border-t pt-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-xs font-medium text-field-label">Fecha y hora</p>
            <p className="text-sm">
              {booking.weekday} {booking.date} · {booking.time} – {hhmm(booking.endMinutes)}
            </p>
          </div>
          {booking.status === "agendada" && (
            <button
              type="button"
              disabled={busy}
              aria-label="Reagendar"
              title="Reagendar"
              aria-expanded={rescheduling}
              onClick={() => setRescheduling((r) => !r)}
              className="-my-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-text-2 hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            >
              {rescheduling ? <X className="h-4 w-4" aria-hidden /> : <Pencil className="h-4 w-4" strokeWidth={1.8} aria-hidden />}
            </button>
          )}
        </div>
      {rescheduling && (
        <div className="space-y-2 rounded-sm bg-subtle p-2">
          <p className="text-xs text-text-3">
            Huecos libres de tu horario. Si el que quieres no está, impón la hora
            y el servidor dirá por qué no.
          </p>
          {nearSlots.length === 0 && (
            <p className="text-sm text-text-3">
              No hay huecos libres en el rango que estás viendo.
            </p>
          )}
          <div className="flex max-h-40 flex-wrap gap-1 overflow-y-auto">
            {nearSlots.slice(0, 40).map((s) => (
              <Button
                key={s.startUtc}
                size="sm"
                variant="secondary"
                disabled={busy}
                onClick={() => void moveUtc(s.startUtc)}
              >
                {s.dayLabel}, {s.time}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <div className="space-y-1">
              <Label htmlFor="res-day">Día</Label>
              <Input
                id="res-day"
                type="date"
                value={customDay}
                onChange={(e) => setCustomDay(e.target.value)}
                className="w-40"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="res-start">Hora</Label>
              <Input
                id="res-start"
                type="time"
                step={300}
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="w-32"
              />
            </div>
            <Button
              size="sm"
              disabled={busy || !customDay || !customStart}
              onClick={() => void moveCustom()}
            >
              Mover
            </Button>
          </div>
          {moveError && <p className="text-xs text-danger">{moveError}</p>}
        </div>
      )}
        <EditableField
          label="Duración"
          labelClassName="text-field-label"
          value={booking.durationMinutes}
          display={`${booking.durationMinutes} min`}
          disabled={busy}
          error={error}
          validate={(minutes) =>
            Number.isInteger(minutes) && minutes >= 5 && minutes <= maxDuration
              ? null
              : `Escribe entre 5 y ${maxDuration} minutos.`
          }
          onSave={(durationMinutes) => update({ durationMinutes })}
        >
          {(draft, setDraft) => (
            <Input
              aria-label="Duración en minutos"
              type="number"
              min={5}
              max={maxDuration}
              value={draft || ""}
              onChange={(e) => setDraft(Number(e.target.value) || 0)}
            />
          )}
        </EditableField>
        {!isBlock && (
          <EditableField
            label="Contacto"
            labelClassName="text-field-label"
            value={booking.contact?.id ?? null}
            display={booking.contact?.name || "Sin contacto"}
            disabled={busy}
            error={error}
            onSave={(id) => update(partyFields(id))}
          >
            {(draft, setDraft) => (
              <ContactPicker
                value={draft}
                selectedContact={booking.contact}
                onChange={(id) => setDraft(id)}
              />
            )}
          </EditableField>
        )}
        {!isBlock && booking.contact && (
          <div>
            <p className="text-xs font-medium text-field-label">Teléfono</p>
            {booking.contact.phone && chatLink ? (
              <a
                href={chatLink}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={`Escribir por WhatsApp a ${booking.contact.name}, ${formatPhone(booking.contact.phone)}`}
                className="-my-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-brand-text underline underline-offset-4"
              >
                <MessageCircle className="h-4 w-4" aria-hidden />
                <span className="tabular-nums">{formatPhone(booking.contact.phone)}</span>
                · Abrir WhatsApp
              </a>
            ) : (
              <p className="text-sm">{booking.contact.phone || "Sin teléfono"}</p>
            )}
          </div>
        )}
        <EditableField
          label="Responsable"
          labelClassName="text-field-label"
          value={booking.userId}
          display={booking.assigneeName ?? "Sin asignar"}
          disabled={busy}
          error={error}
          onSave={(userId) => update({ userId })}
        >
          {(draft, setDraft) => <MemberPicker label="Elige a la persona" value={draft} onChange={setDraft} />}
        </EditableField>
        <EditableField
          label="Lugar o modalidad"
          labelClassName="text-field-label"
          value={booking.location ?? ""}
          display={booking.location ?? "Sin indicar"}
          disabled={busy}
          error={error}
          onSave={(location) => update({ location: location.trim() || null })}
        >
          {(draft, setDraft) => (
            <Input aria-label="Lugar o modalidad" maxLength={255} value={draft} onChange={(e) => setDraft(e.target.value)} />
          )}
        </EditableField>
        {booking.meetingLink && (
          <div>
            <p className="text-xs font-medium text-field-label">Enlace</p>
            <a
              href={webHref(booking.meetingLink) ?? undefined}
              target="_blank"
              rel="noreferrer noopener"
              className="text-sm text-brand-text hover:underline"
            >
              Unirse a la reunión
            </a>
          </div>
        )}
        <EditableField
          label="Notas"
          labelClassName="text-field-label"
          value={booking.notes ?? ""}
          display={<span className="whitespace-pre-wrap">{booking.notes ?? "Sin notas"}</span>}
          disabled={busy}
          error={error}
          onSave={(notes) => update({ notes: notes.trim() || null })}
        >
          {(draft, setDraft) => (
            <Textarea aria-label="Notas" rows={4} value={draft} onChange={(e) => setDraft(e.target.value)} />
          )}
        </EditableField>
      </div>

      {booking.linkPending && booking.status !== "cancelada" && (
        <div className="space-y-2 rounded-sm bg-subtle p-2">
          <p className="text-sm text-text-2">
            Esta cita quedó sin enlace: el proveedor no respondió.
          </p>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy}
            onClick={() => void onAct({ action: "retry_link" })}
          >
            Reintentar enlace
          </Button>
        </div>
      )}

      {/* Lo que no es un dato de la cita sino su desenlace. Plegado: se usa una
          vez por cita y no debe competir con lo que se viene a leer. */}
      <details className="group border-t pt-1">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between text-sm text-text-2 [&::-webkit-details-marker]:hidden">
          Más acciones
          <ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <div className="flex flex-wrap gap-2 pb-1 pt-1">
          {booking.status === "agendada" && !isBlock && (
            <>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void onAct({ action: "status", status: "realizada" })}>
                Realizada
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void onAct({ action: "status", status: "no_show" })}>
                No asistió
              </Button>
            </>
          )}
          {booking.status === "agendada" && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void onAct({ action: "cancel" })}>
              {isBlock ? "Quitar bloqueo" : "Cancelar cita"}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="text-danger-text"
            disabled={busy}
            onClick={async () => {
              const item = isBlock ? "bloqueo" : "cita";
              if (await confirmAction({ title: `¿Eliminar definitivamente ${isBlock ? "este" : "esta"} ${item}?`, description: "Esta acción no se puede deshacer.", confirmLabel: `Eliminar ${item}`, tone: "danger" })) {
                void onDelete();
              }
            }}
          >
            <Trash2 className="h-4 w-4" />
            {isBlock ? "Eliminar bloqueo" : "Eliminar cita"}
          </Button>
        </div>
      </details>
    </aside>
  );
}
