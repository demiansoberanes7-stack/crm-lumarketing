import { PasswordForm } from "@/components/account/password-form";

export const metadata = { title: "Mi cuenta" };

export default function AccountPage() {
  return (
    <div className="mx-auto w-full max-w-lg space-y-4 p-4 md:p-6">
      <h1 className="text-lg font-semibold">Mi cuenta</h1>
      <PasswordForm />
    </div>
  );
}
