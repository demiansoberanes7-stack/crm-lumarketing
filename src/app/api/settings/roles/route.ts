import { z } from "zod";
import { apiError, parseBody, withAuth, withPermission } from "@/lib/api";
import { MODULE_IDS, ROLE_IDS, isRoleId } from "@/lib/crm/permissions";
import type { RoleId, RolePermissionsMatrix } from "@/types/crm";
import {
  getRolePermissions,
  resetRolePermissions,
  saveRolePermissions,
} from "@/server/permisos/service";

export const dynamic = "force-dynamic";

const permissionSchema = z
  .object({
    view: z.boolean(),
    create: z.boolean(),
    edit: z.boolean(),
    delete: z.boolean(),
    assign: z.boolean(),
  })
  .strict();

const matrixSchema = z
  .object({
    administrador: z.record(z.string(), permissionSchema),
    asesor: z.record(z.string(), permissionSchema),
  })
  .strict()
  .superRefine((matrix, ctx) => {
    for (const role of ROLE_IDS) {
      const modules = Object.keys(matrix[role]).sort();
      const expected = [...MODULE_IDS].sort();
      if (modules.length !== expected.length || modules.some((module, index) => module !== expected[index])) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [role],
          message: "La matriz debe incluir exactamente los módulos del catálogo",
        });
      }
    }
  });

/** La matriz no contiene credenciales ni datos personales; puede leerla cualquier miembro. */
export const GET = withAuth(async (session) => {
  const snapshot = await getRolePermissions(session.organizationId);
  return Response.json({
    matrix: snapshot.matrix,
    persisted: snapshot.persisted,
    updatedAt: snapshot.updatedAt,
  });
});

export const PUT = withPermission("roles", "edit", async (session, req: Request) => {
  const body = await parseBody(req, matrixSchema);
  if (!body.ok) return body.response;
  const result = await saveRolePermissions(
    session.organizationId,
    session.userId,
    body.data as RolePermissionsMatrix,
  );
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({
    matrix: result.snapshot.matrix,
    persisted: result.snapshot.persisted,
    updatedAt: result.snapshot.updatedAt,
  });
});

const resetSchema = z
  .object({ role: z.string().optional() })
  .strict()
  .refine((value) => value.role === undefined || isRoleId(value.role), {
    message: "Rol desconocido",
  });

export const POST = withPermission("roles", "edit", async (session, req: Request) => {
  const body = await parseBody(req, resetSchema);
  if (!body.ok) return body.response;
  const result = await resetRolePermissions(
    session.organizationId,
    session.userId,
    session,
    body.data.role as RoleId | undefined,
  );
  if (!result.ok) return apiError(result.status, result.code, result.message);
  return Response.json({
    matrix: result.snapshot.matrix,
    persisted: result.snapshot.persisted,
    updatedAt: result.snapshot.updatedAt,
  });
});
