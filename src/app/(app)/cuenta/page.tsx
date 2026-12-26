import { PageHeader } from "@/components/page-header";
import { PasswordForm } from "@/components/account/password-form";

export const metadata = { title: "Mi cuenta" };

export default function AccountPage() {
  return (
    <div className="flex h-full flex-col">
      <PageHeader title="Mi cuenta" description="Cambia la contraseña con la que entras al CRM." />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-lg">
          <PasswordForm />
        </div>
      </div>
    </div>
  );
}
