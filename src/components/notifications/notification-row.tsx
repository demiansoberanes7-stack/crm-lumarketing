"use client";

import Link from "next/link";
import { MailOpen, Mail } from "lucide-react";
import { MODULES, PRIORITY_LABELS, type Priority } from "@/lib/notifications/catalog";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { SwipeRow } from "./swipe-row";
import { when, type NotificationItem } from "./api";

const TONE: Record<Priority, "destructive" | "warning" | "secondary"> = {
  critica: "destructive", alta: "warning", media: "secondary", baja: "secondary", informativa: "secondary",
};

/** Solo alta y crítica llevan etiqueta: si todo resalta, nada resalta. */
export function PriorityBadge({ priority, always = false }: { priority: Priority; always?: boolean }) {
  if (!always && priority !== "alta" && priority !== "critica") return null;
  return <Badge variant={TONE[priority]}>{PRIORITY_LABELS[priority]}</Badge>;
}

export function NotificationRow({ item, onRead, onDelete, onOpen }: {
  item: NotificationItem;
  onRead: (item: NotificationItem, read: boolean) => void;
  onDelete: (item: NotificationItem) => void;
  onOpen?: () => void;
}) {
  const unread = !item.readAt;
  const content = (
    <>
      <span className="flex min-w-0 items-start gap-2">
        <span aria-hidden className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", unread ? "bg-brand" : "bg-transparent")} />
        <span className={cn("min-w-0 break-words text-sm", unread ? "font-semibold" : "text-text-2")}>
          {unread && <span className="sr-only">Sin leer. </span>}
          {item.title}
          {item.occurrences > 1 && <span className="font-normal text-text-3"> ({item.occurrences} veces)</span>}
        </span>
      </span>
      {item.body && <span className="block break-words pl-4 text-[13px] text-text-2">{item.body}</span>}
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-4 text-xs text-text-3">
        <PriorityBadge priority={item.priority} />
        <span>{MODULES[item.module] ?? "CRM"}</span>
        <time dateTime={item.deliveredAt}>{when(item.deliveredAt)}</time>
      </span>
    </>
  );
  const className = "min-w-0 flex-1 space-y-1 rounded-md px-2 py-2.5 text-left";
  return (
    <SwipeRow label={item.title} onDelete={() => onDelete(item)}>
      {item.href ? (
        <Link href={item.href} draggable={false} className={cn(className, "hover:bg-accent")} onClick={() => { if (unread) onRead(item, true); onOpen?.(); }}>{content}</Link>
      ) : <div className={className}>{content}</div>}
      <button
        type="button"
        onClick={() => onRead(item, unread)}
        aria-label={`${unread ? "Marcar como leído" : "Marcar como no leído"}: ${item.title}`}
        title={unread ? "Marcar como leído" : "Marcar como no leído"}
        className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-md text-text-3 hover:bg-accent hover:text-foreground"
      >
        {unread ? <MailOpen className="h-4 w-4" strokeWidth={1.8} /> : <Mail className="h-4 w-4" strokeWidth={1.8} />}
      </button>
    </SwipeRow>
  );
}
