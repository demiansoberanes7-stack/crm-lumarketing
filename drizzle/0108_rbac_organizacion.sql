-- 0108 — RBAC persistente por organización.
-- Aditiva: las organizaciones sin filas conservan la política inicial de la aplicación.

CREATE TABLE IF NOT EXISTS "organization_role_permission" (
  "id" varchar(255) PRIMARY KEY NOT NULL,
  "organization_id" varchar(255) NOT NULL REFERENCES "organization"("id") ON DELETE CASCADE,
  "role" varchar(30) NOT NULL,
  "module" varchar(40) NOT NULL,
  "can_view" boolean NOT NULL DEFAULT false,
  "can_create" boolean NOT NULL DEFAULT false,
  "can_edit" boolean NOT NULL DEFAULT false,
  "can_delete" boolean NOT NULL DEFAULT false,
  "can_assign" boolean NOT NULL DEFAULT false,
  "updated_by_user_id" varchar(255) REFERENCES "user"("id") ON DELETE SET NULL,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "organization_role_permission_role_check"
    CHECK ("role" IN ('administrador', 'asesor')),
  CONSTRAINT "organization_role_permission_module_check"
    CHECK ("module" IN (
      'dashboard', 'propiedades', 'prospectos', 'agenda', 'rentas',
      'expedientes', 'mensajeria', 'reportes', 'roles', 'configuracion'
    )),
  CONSTRAINT "organization_role_permission_actions_require_view_check"
    CHECK (
      "can_view" OR NOT ("can_create" OR "can_edit" OR "can_delete" OR "can_assign")
    )
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "organization_role_permission_org_role_module_uq"
  ON "organization_role_permission" ("organization_id", "role", "module");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "organization_role_permission_org_idx"
  ON "organization_role_permission" ("organization_id");
