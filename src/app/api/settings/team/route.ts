import { notifySoon } from "@/server/notifications/events";
import { resolveApplication } from "@/server/catalog/advisor-applications";
import { planBlock } from "@/server/saas/access";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { apiError, parseBody, withAdmin } from "@/lib/api";
import { getAuth, runInternalSignup } from "@/lib/auth";
import { getDb, schema } from "@/lib/db";
import { newId } from "@/lib/db/ids";
import { scoped } from "@/lib/db/tenant";
import { resetMemberPassword } from "@/server/auth/instance-admin";
import { publish } from "@/server/events/bus";
import { canChangeRole, canManageTeam } from "@/lib/auth/team-roles";

export const dynamic = "force-dynamic";

/** La del propietario no la cambia nadie más; la de un administrador, solo el propietario. */
function canResetPassword(
  session: { userId: string; role: string },
  target: { userId: string; role: string }
): boolean {
  if (target.userId === session.userId || target.role === "owner") return false;
  return session.role === "owner" || target.role !== "admin";
}

export const GET = withAdmin(async (session) => {
  if (!canManageTeam(session.role)) {
    return apiError(403, "forbidden", "Solo el propietario o un administrador puede consultar el equipo.");
  }
  const db = getDb();
  const members = await db
    .select({
      id: schema.member.id,
      userId: schema.member.userId,
      role: schema.member.role,
      createdAt: schema.member.createdAt,
      name: schema.user.name,
      email: schema.user.email,
    })
    .from(schema.member)
    .innerJoin(schema.user, eq(schema.member.userId, schema.user.id))
    .where(scoped(schema.member.organizationId, session.organizationId));
  return Response.json({
    members: members.map((m) => ({
      id: m.id,
      role: m.role,
      name: m.name,
      email: m.email,
      createdAt: m.createdAt.toISOString(),
      canDelete: m.role !== "owner" && m.userId !== session.userId,
      canResetPassword: canResetPassword(session, m),
      canChangeRole: canChangeRole(session, m),
    })),
  });
});

const createSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  role: z.enum(["member", "admin"]).default("member"),
  /** La solicitud de la página pública que se acepta al crear la cuenta. */
  applicationId: z.string().min(1).max(255).optional(),
});

/** Alta de cuenta de equipo (owner/admin): email + contraseña temporal (FR-061). */
export const POST = withAdmin(async (session, req: Request) => {
  if (!canManageTeam(session.role)) {
    return apiError(403, "forbidden", "Solo el propietario o un administrador puede crear cuentas");
  }
  const body = await parseBody(req, createSchema);
  if (!body.ok) return body.response;
  const full = await planBlock(session.organizationId, "usuarios");
  if (full) return apiError(422, "plan_limit", full);

  const auth = getAuth();
  let newUserId: string;
  try {
    const result = await runInternalSignup(() =>
      auth.api.signUpEmail({
        body: {
          name: body.data.name,
          email: body.data.email,
          password: body.data.password,
        },
      })
    );
    newUserId = result.user.id;
  } catch (err) {
    const message = err instanceof Error ? err.message : "";
    // zod ya validó formato y longitud de la contraseña, así que el texto de
    // Better Auth nunca aporta algo accionable al usuario: solo filtraría
    // detalles internos de la instancia.
    console.error("[settings/team] Alta de miembro falló:", err);
    if (/exist|in use/i.test(message)) {
      return apiError(409, "duplicate", "Ya existe una cuenta con ese correo");
    }
    return apiError(422, "member_creation_failed", "No se pudo crear la cuenta del miembro");
  }

  const db = getDb();
  // El alta abre una sesión que nadie va a usar: no se deja vigente.
  await db.delete(schema.session).where(eq(schema.session.userId, newUserId));
  await db
    .insert(schema.member)
    .values({
      id: newId("member"),
      organizationId: session.organizationId,
      userId: newUserId,
      role: body.data.role,
    })
    .onConflictDoNothing();
  if (body.data.applicationId) await resolveApplication(session.organizationId, body.data.applicationId, "aceptada", session.userId);
  notifySoon(session.organizationId, "team.joined");

  return Response.json({ ok: true }, { status: 201 });
});

const patchSchema = z.union([
  z.object({ memberId: z.string().min(1), role: z.enum(["member", "admin"]) }).strict(),
  z.object({ memberId: z.string().min(1), password: z.string().min(8).max(128) }).strict(),
]);

/**
 * Cambia el rol (`role`) o pone una contraseña temporal (`password`).
 *
 * Contraseña temporal nueva para quien olvidó la suya. Cierra sus sesiones. Si
 * esa persona también pertenece a otro negocio no se toca: quien administra este
 * podría entrar al otro con ella.
 */
export const PATCH = withAdmin(async (session, req: Request) => {
  const body = await parseBody(req, patchSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const [target] = await db
    .select({ userId: schema.member.userId, role: schema.member.role })
    .from(schema.member)
    .where(
      and(
        scoped(schema.member.organizationId, session.organizationId),
        eq(schema.member.id, body.data.memberId)
      )
    )
    .limit(1);
  if (!target) return apiError(404, "not_found", "Miembro no encontrado");

  if ("role" in body.data) {
    if (!canChangeRole(session, target)) {
      return apiError(
        403,
        "forbidden",
        target.role === "admin" && target.userId !== session.userId
          ? "Solo el propietario puede quitar el rol de administrador"
          : "No puedes cambiar el rol de esta cuenta"
      );
    }
    if (target.role === body.data.role) return Response.json({ ok: true });
    // El rol leído va en el WHERE: si alguien lo cambió entretanto, el permiso
    // que se comprobó arriba ya no corresponde.
    const changed = await db
      .update(schema.member)
      .set({ role: body.data.role })
      .where(
        and(
          scoped(schema.member.organizationId, session.organizationId),
          eq(schema.member.id, body.data.memberId),
          eq(schema.member.role, target.role)
        )
      )
      .returning({ id: schema.member.id });
    if (changed.length === 0) {
      return apiError(409, "conflict", "El rol de esta cuenta acaba de cambiar. Actualiza la lista.");
    }
    publish(session.organizationId, { type: "member.access", data: { userId: target.userId, change: "role" } });
    return Response.json({ ok: true });
  }

  if (!canResetPassword(session, target)) {
    return apiError(403, "forbidden", "No puedes cambiar la contraseña de esta cuenta");
  }
  const [memberships] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.member)
    .where(eq(schema.member.userId, target.userId));
  if ((memberships?.count ?? 0) > 1) {
    return apiError(
      409,
      "shared_account",
      "Esta persona también pertenece a otro negocio: debe cambiar su contraseña desde su propia cuenta"
    );
  }

  await resetMemberPassword(
    { userId: session.userId, organizationId: session.organizationId },
    { organizationId: session.organizationId, userId: target.userId, password: body.data.password }
  );
  publish(session.organizationId, { type: "member.access", data: { userId: target.userId, change: "removed" } });
  return Response.json({ ok: true });
});

const deleteSchema = z.object({ memberId: z.string().min(1) });

/**
 * Baja de un miembro del negocio. Nunca borra al propietario ni la propia
 * cuenta. Si la persona no pertenece a otro negocio, se elimina su cuenta
 * completa (sesiones y credenciales incluidas) para que conserve el correo
 * disponible; si pertenece a otro, solo se retira la membresía.
 */
export const DELETE = withAdmin(async (session, req: Request) => {
  if (!canManageTeam(session.role)) {
    return apiError(403, "forbidden", "Solo el propietario o un administrador puede eliminar miembros");
  }
  const body = await parseBody(req, deleteSchema);
  if (!body.ok) return body.response;

  const db = getDb();
  const target = await db
    .select({ id: schema.member.id, userId: schema.member.userId, role: schema.member.role })
    .from(schema.member)
    .where(
      and(
        scoped(schema.member.organizationId, session.organizationId),
        eq(schema.member.id, body.data.memberId)
      )
    )
    .limit(1)
    .then((rows) => rows[0]);

  if (!target) return apiError(404, "not_found", "Miembro no encontrado");
  if (target.userId === session.userId) {
    return apiError(400, "self_delete", "No puedes eliminar tu propia cuenta");
  }
  if (target.role === "owner") {
    return apiError(400, "owner_protected", "No se puede eliminar al propietario del negocio");
  }

  const [memberships] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(schema.member)
    .where(eq(schema.member.userId, target.userId));

  try {
    if ((memberships?.count ?? 0) > 1) {
      await db.delete(schema.member).where(eq(schema.member.id, target.id));
    } else {
      await db.delete(schema.user).where(eq(schema.user.id, target.userId));
    }
  } catch (err) {
    console.error("[settings/team] Baja de miembro falló:", err);
    return apiError(409, "member_delete_failed", "No se pudo eliminar el miembro. Vuelve a intentarlo.");
  }

  // Lo saca de la pantalla que tenga abierta, sin esperar a que haga clic.
  publish(session.organizationId, { type: "member.access", data: { userId: target.userId, change: "removed" } });
  return Response.json({ ok: true });
});
