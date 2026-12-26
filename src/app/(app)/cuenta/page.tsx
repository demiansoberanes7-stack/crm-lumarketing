import { redirect } from "next/navigation";

/** La contraseña vive ahora en Ajustes; la dirección anterior sigue llegando. */
export default function AccountRedirect() {
  redirect("/settings/cuenta");
}
