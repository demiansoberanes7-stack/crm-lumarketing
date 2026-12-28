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

type Item = { id: string; label: string; status: string };
const countDone = (items: { status: string }[]) => `${items.filter((item) => markOf(item.status) === "hecho").length} de ${items.length} ${items.length === 1 ? "terminada" : "terminadas"}`;

function Line({ item, small = false }: { item: Item; small?: boolean }) {
  const mark = MARK[markOf(item.status)];
  return (
    <div className={`flex items-start gap-3 ${small ? "py-2 text-sm" : ""}`}>
      <mark.icon className={`shrink-0 ${small ? "h-4 w-4 translate-y-0.5" : "mt-0.5 h-5 w-5"} ${mark.className}`} aria-hidden />
      <span className={`min-w-0 flex-1 break-words ${small ? "" : "font-semibold"}`}>{item.label}</span>
      <span className="shrink-0 text-sm text-text-2">{mark.label}</span>
    </div>
  );
}

const TaskLines = ({ tasks }: { tasks: { id: string; title: string; status: string }[] }) => tasks.map((task) => <li key={task.id}><Line small item={{ id: task.id, label: task.title, status: task.status }} /></li>);

/** Página del cliente: cómo va su proyecto y dónde deja sus notas y dudas. */
export default async function ProgressPage({ params }: { params: Promise<{ token: string }> }) {
  if (!featureOn("proyectos")) notFound();
  const { token } = await params;
  const progress = await publicProgress(token);
  if (!progress) notFound();
  const status: ProjectStatus = progress.status;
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
        {progress.steps.length > 0 && (
          <section aria-label="Etapas">
            <h2 className="text-lg font-bold">Etapas</h2>
            <p className="text-sm text-text-2">{countDone(progress.steps)}</p>
            <ul className="mt-2 divide-y">
              {progress.steps.map((step) => (
                <li key={step.key} className="py-3">
                  <Line item={{ id: step.key, label: step.label, status: step.status }} />
                  {step.tasks.length > 0 && <ul aria-label={`Tareas de ${step.label}`} className="ml-2.5 mt-1 border-l pl-5"><TaskLines tasks={step.tasks} /></ul>}
                </li>
              ))}
            </ul>
          </section>
        )}
        {progress.otherTasks.length > 0 && (
          <section aria-label="Tareas">
            <h2 className="text-lg font-bold">{progress.steps.length ? "Otras tareas" : "Tareas"}</h2>
            <p className="text-sm text-text-2">{countDone(progress.otherTasks)}</p>
            <ul className="mt-2 divide-y"><TaskLines tasks={progress.otherTasks} /></ul>
          </section>
        )}
        <ProgressNotes token={token} initial={progress.notes.map((note) => ({ ...note, createdAt: note.createdAt.toISOString() }))} />
      </article>
    </main>
  );
}
