import { hasPermission } from "@/lib/auth/permissions";
import { advisorId } from "@/server/auth/advisor-scope";
import { withAuth } from "@/lib/api";
import { dayIsoInTz } from "@/lib/time/slots";
import { getSettings } from "@/server/agenda/settings";
import { listAllTasks } from "@/server/projects/tasks";
import { listDebts } from "@/server/finances/debts";

export const dynamic = "force-dynamic";

/** Project tasks projected into the existing calendar; project_task is the source of truth. */
export const GET = withAuth(async (session, req: Request) => {
  const url = new URL(req.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  const settings = await getSettings(session.organizationId, session.userId);
  const [tasks, debts] = await Promise.all([
    listAllTasks(session.organizationId, { assigneeId: advisorId(session) ?? undefined }),
    // Lo que debe el negocio es de Contabilidad: no aparece en la agenda de un asesor.
    hasPermission(session.role, "finances:access") ? listDebts(session.organizationId) : [],
  ]);

  const debtTasks = debts
    .filter((debt) => debt.status !== "pagada" && debt.status !== "cancelada" && Boolean(debt.nextPaymentDate))
    .filter((debt) => !from || !debt.nextPaymentDate || debt.nextPaymentDate >= from)
    .filter((debt) => !to || !debt.nextPaymentDate || debt.nextPaymentDate <= to)
    .map((debt) => ({
      id: `debt:${debt.id}`,
      projectId: null,
      projectName: debt.creditor,
      title: `Pago de deuda: ${debt.concept}`,
      estado: debt.status,
      priority: null,
      assigneeName: null,
      dueDate: debt.nextPaymentDate ? `${debt.nextPaymentDate}T09:00:00.000Z` : null,
      startAt: null,
      endAt: null,
      dayIso: debt.nextPaymentDate ?? "",
      startMinutes: 9 * 60,
      endMinutes: 10 * 60,
      activityType: "deuda" as const,
    }));

  const filtered = tasks.filter((task) => {
    const day = task.startAt
      ? dayIsoInTz(task.startAt, settings.timezone)
      : task.dueDate?.toISOString().slice(0, 10);
    return Boolean(day && (!from || day >= from) && (!to || day <= to));
  });

  return Response.json({
    tasks: [
      ...debtTasks,
      ...filtered.map((task) => ({
      id: task.id,
      projectId: task.projectId,
      projectName: task.projectName,
      title: task.title,
      estado: task.estado,
      priority: task.priority,
      assigneeName: task.assigneeName,
      dueDate: task.dueDate?.toISOString() ?? null,
      startAt: task.startAt?.toISOString() ?? null,
      endAt: task.endAt?.toISOString() ?? null,
      dayIso: task.startAt ? dayIsoInTz(task.startAt, settings.timezone) : task.dueDate?.toISOString().slice(0, 10) ?? "",
      startMinutes: task.startAt ? wallMinutes(task.startAt, settings.timezone) : 9 * 60,
      endMinutes: task.endAt ? wallMinutes(task.endAt, settings.timezone) : task.startAt ? wallMinutes(task.startAt, settings.timezone) + 60 : 10 * 60,
    }))],
  });
});

function wallMinutes(instant: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Number(values.hour) * 60 + Number(values.minute);
}
