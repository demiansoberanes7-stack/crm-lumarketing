import { describe, expect, it } from "vitest";
import { isPublicAuthRoute } from "@/server/auth/public-routes";

const open = (path: string) => isPublicAuthRoute(`https://crm.test/api/auth${path}`);

describe("rutas públicas de acceso", () => {
  it.each(["/sign-in/email", "/sign-up/email", "/sign-out", "/get-session", "/request-password-reset", "/reset-password",
    "/reset-password/AbC_12-3?callbackURL=%2Fx", "/verify-email?token=t"])("abre %s", (path) => expect(open(path)).toBe(true));
  it.each(["/organization/delete", "/organization/list", "/organization/update", "/organization/update-member-role",
    "/change-password", "/update-user", "/delete-user", "/list-sessions", "/reset-password/a/b",
    "/sign-in/email/../../organization/delete", "/organization%2Fdelete", "//organization/delete", "/", ""])(
    "cierra %s", (path) => expect(open(path)).toBe(false));
});
