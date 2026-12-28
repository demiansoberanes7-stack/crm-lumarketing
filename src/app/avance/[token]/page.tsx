import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CheckCircle2, Circle, CircleDot } from "lucide-react";
import { ProgressNotes } from "@/components/projects/progress-notes";
import { Badge } from "@/components/ui/badge";
import { PROJECT_STATUS_BADGE, PROJECT_STATUS_LABELS, type ProjectStatus } from "@/lib/project-types";
import { featureOn } from "@/server/features";
import { publicProgress } from "@/server/projects/progress";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Avance del proyecto", robots: { index: false, follow: false }, referrer: "no-referrer" };

type Mark = "hecho" | "en_curso" | "pendiente";
const MARK = {
  hecho: { icon: CheckCircle2, className: "text-success-text", label: "Terminado" },
  en_curso: { icon: CircleDot, className: "text-info", label: "En proceso" },
  pendiente: { icon: Circle, className: "text-text-3", label: "Pendiente" },
} as const;
const markOf = (status: string): Mark => (status === "completado" || status === "terminado" ? "hecho" : status === "en_proceso" ? "en_curso" : "pendiente");

function Progress({ title, items }: { title: string; items: { id: string; label: string; status: string }[] }) {
  const done = items.filter((item) => markOf(item.status) === "hecho").length;
  return (
    <section aria-label={title}>
      <h2 className="text-lg font-bold">{title}</h2>
      <p className="text-sm text-text-2">{done} de {items.length} {items.length === 1 ? "terminada" : "terminadas"}</p>
      <ul className="mt-2 divide-y">
        {items.map((item) => {
          const mark = MARK[markOf(item.status)];
          return (
            <li key={item.id} className="flex items-start gap-3 py-3">
              <mark.icon className={`mt-0.5 h-5 w-5 shrink-0 ${mark.className}`} aria-hidden />
              <span className="min-w-0 flex-1 break-words">{item.label}</span>
              <span className="shrink-0 text-sm text-text-2">{mark.label}</span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Página del cliente: cómo va su proyecto y dónde deja sus notas y dudas. */
export default async function ProgressPage({ params }: { params: Promise<{ token: string }> }) {
  if (!featureOn("proyectos")) notFound();
  const { token } = await params;
  const progress = await publicProgress(token);
  if (!progress) notFound();
  const status = progress.status as ProjectStatus;
  return (
    <main className="min-h-dvh bg-app px-4 py-8 sm:py-12">
      <article className="mx-auto max-w-lg space-y-7 rounded-xl border bg-card p-5 sm:p-8">
        <header>
          <p className="break-words text-sm font-semibold text-text-2">{progress.businessName}</p>
          <h1 className="mt-1 break-words text-2xl font-bold">{progress.name}</h1>
          <Badge variant={PROJECT_STATUS_BADGE[status] ?? "secondary"} className="mt-2">{PROJECT_STATUS_LABELS[status] ?? status}</Badge>
          <div className="mt-5 flex items-center gap-3">
            <div role="progressbar" aria-label="Avance del proyecto" aria-valuenow={progress.avance} aria-valuemin={0} aria-valuemax={100} className="h-3 flex-1 overflow-hidden rounded-full bg-secondary"><div className="h-full bg-info" style={{ width: `${progress.avance}%` }} /></div>
            <span className="font-semibold tabular-nums">{progress.avance}%</span>
          </div>
        </header>
        {progress.steps.length > 0 && <Progress title="Etapas" items={progress.steps.map((step) => ({ id: step.key, label: step.label, status: step.status }))} />}
        {progress.tasks.length > 0 && <Progress title="Tareas" items={progress.tasks.map((task) => ({ id: task.id, label: task.title, status: task.estado }))} />}
        <ProgressNotes token={token} initial={progress.notes.map((note) => ({ ...note, createdAt: note.createdAt.toISOString() }))} />
      </article>
    </main>
  );
}
