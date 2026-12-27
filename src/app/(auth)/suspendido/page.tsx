import { redirect } from "next/navigation";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { isSessionSuspended } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function SuspendedPage() {
  if (!(await isSessionSuspended())) redirect("/inicio");
  return (
    <Card className="pt-12 text-center shadow-md">
      <CardHeader><CardTitle>Este negocio está suspendido</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        <p>Por ahora no se puede entrar. Tu información está guardada y no se ha borrado nada.</p>
        <p>Comunícate con quien te da el servicio para reactivarlo.</p>
        <SignOutButton />
      </CardContent>
    </Card>
  );
}
