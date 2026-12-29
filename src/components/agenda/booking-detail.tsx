"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EditableField } from "@/components/ui/editable-field";
import { DateTile, RecordGrid, RecordHero, RecordItem } from "@/components/ui/record-sheet";
import { Textarea } from "@/components/ui/textarea";
import { CalendarClock, CalendarX, Check, ChevronDown, ChevronRight, CircleSlash, FolderCheck, MessageCircle, RotateCcw, Trash2, X } from "lucide-react";
import { webHref } from "@/lib/safe-url";
import { cn, formatPhone } from "@/lib/utils";
import { whatsappLink } from "@/lib/whatsapp-link";
import { hhmm } from "@/lib/agenda/view-model";
import { durationLabel, RescheduleForm } from "@/components/agenda/reschedule-form";
import { STATUS_BADGE, STATUS_LABEL } from "@/components/agenda/labels";
import { ARCHIVED_STATUSES, type BookingDto, type SlotDto } from "@/lib/agenda/dto";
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
  const isArchived = !isBlock && (ARCHIVED_STATUSES as readonly string[]).includes(booking.status);
  const chatLink = whatsappLink(booking.contact?.phone ?? "");
  const maxDuration = isBlock ? 1440 : 600;
  const [rescheduling, setRescheduling] = useState(false);

  // Solo viaja el dato que se tocó: corregir una nota jamás debe re-validar el
  // hueco ni pisar lo que otra persona cambió mientras tanto.
  const update = (fields: Record<string, unknown>) => onAct({ action: "update", ...fields });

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
              display={<span className="flex items-center gap-1"><h3 className="min-w-0 text-lg font-semibold leading-snug">{booking.title ?? "Cita"}</h3><ChevronRight className="h-4 w-4 shrink-0 text-text-2" aria-hidden /></span>}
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

      <RecordHero
        data-booking-when
        className="relative"
        lead={<DateTile top={new Date(`${booking.dayIso}T12:00:00Z`).toLocaleDateString("es-MX", { month: "short", timeZone: "UTC" }).replace(".", "")} day={Number(booking.dayIso.slice(8, 10))} />}
        aside={booking.status === "agendada" ? <ChevronDown className={cn("h-5 w-5 text-text-2 transition-transform", rescheduling && "rotate-180")} aria-hidden /> : null}
        footer={<>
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
        </>}
      >
        <p className="text-lg font-bold leading-snug tabular-nums max-md:text-[15px]">{booking.time} – {hhmm(booking.endMinutes)}</p>
        <p className="text-sm text-text-2">{booking.weekday} {booking.date} · {durationLabel(booking.durationMinutes)}</p>
        {booking.status === "agendada" && (
          <button
            type="button"
            disabled={busy}
            aria-label="Reagendar"
            title="Reagendar"
            aria-expanded={rescheduling}
            onClick={() => setRescheduling((r) => !r)}
            className="absolute inset-0 rounded-[17px] hover:bg-foreground/5 active:bg-foreground/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed"
          />
        )}
      </RecordHero>
      {rescheduling && <RescheduleForm booking={booking} timezone={timezone} slots={slots} busy={busy} onAct={onAct} onDone={() => setRescheduling(false)} />}

      <RecordGrid>
        <EditableField
          label="Notas"
          className="col-span-full"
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
        {/* En una cita agendada va junto a la fecha y se cambia al reagendar. */}
        {booking.status !== "agendada" && <EditableField
          label="Duración"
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
        </EditableField>}
        {!isBlock && (
          <EditableField
            label="Contacto"
            className="col-span-full"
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
          <RecordItem label="Teléfono" className="col-span-full">
            {booking.contact.phone && chatLink ? (
              <a
                href={chatLink}
                target="_blank"
                rel="noreferrer noopener"
                aria-label={`Escribir por WhatsApp a ${booking.contact.name}, ${formatPhone(booking.contact.phone)}`}
                className="-my-2.5 inline-flex min-h-10 items-center gap-1.5 text-brand-text underline underline-offset-4"
              >
                <MessageCircle className="h-4 w-4" aria-hidden />
                <span className="tabular-nums">{formatPhone(booking.contact.phone)}</span>
                · Abrir WhatsApp
              </a>
            ) : (
              <p>{booking.contact.phone || "Sin teléfono"}</p>
            )}
          </RecordItem>
        )}
        <EditableField
          label="Responsable"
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
          <RecordItem label="Enlace" className="col-span-full">
            <a
              href={webHref(booking.meetingLink) ?? undefined}
              target="_blank"
              rel="noreferrer noopener"
              className="text-sm text-brand-text hover:underline"
            >
              Unirse a la reunión
            </a>
          </RecordItem>
        )}
      </RecordGrid>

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

      <section aria-label="Acciones" className="border-t pt-3">
        <h3 className="mb-2 text-sm font-semibold">Acciones</h3>
        <div className="grid grid-cols-2 gap-2 pb-1">
          {booking.status === "agendada" && !isBlock && (
            <>
              <Button className="h-12 bg-success-text text-background hover:opacity-90" disabled={busy} onClick={() => void onAct({ action: "status", status: "realizada" })}>
                <Check aria-hidden /> Realizada
              </Button>
              <Button className="h-12 bg-warning-text text-background hover:opacity-90" disabled={busy} onClick={() => void onAct({ action: "status", status: "no_show" })}>
                <CircleSlash aria-hidden /> No se realizó
              </Button>
              <Button variant="outline" className="h-12" disabled={busy} onClick={() => void onAct({ action: "status", status: "concluida" })}>
                <FolderCheck aria-hidden /> Concluida
              </Button>
            </>
          )}
          {booking.status === "agendada" && (
            isBlock ? (
              <Button variant="outline" className="h-12" disabled={busy} onClick={() => void onAct({ action: "cancel" })}>
                <CalendarX aria-hidden /> Quitar bloqueo
              </Button>
            ) : (
              <Button variant="outline" className="h-12" disabled={busy} onClick={() => setRescheduling(true)}>
                <CalendarClock aria-hidden /> Reagendar cita
              </Button>
            )
          )}
          {isArchived && (
            <Button variant="outline" className="h-12" disabled={busy} onClick={() => void onAct({ action: "status", status: "agendada" })}>
              <RotateCcw aria-hidden /> Volver a abrir
            </Button>
          )}
          <Button
            className="h-12 bg-danger-text text-background hover:opacity-90"
            disabled={busy}
            onClick={async () => {
              const item = isBlock ? "bloqueo" : "cita";
              if (await confirmAction({ title: `¿Eliminar definitivamente ${isBlock ? "este" : "esta"} ${item}?`, description: "Esta acción no se puede deshacer.", confirmLabel: `Eliminar ${item}`, tone: "danger" })) {
                void onDelete();
              }
            }}
          >
            <Trash2 aria-hidden /> {isBlock ? "Eliminar bloqueo" : "Eliminar cita"}
          </Button>
        </div>
      </section>
    </aside>
  );
}
