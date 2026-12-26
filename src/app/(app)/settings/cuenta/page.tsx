import { PasswordForm } from "@/components/account/password-form";

export const metadata = { title: "Mi cuenta" };

export default function AccountPage() {
  return (
    <div className="max-w-lg">
      <PasswordForm />
    </div>
  );
}
