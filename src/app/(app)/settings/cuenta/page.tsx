import { PasswordForm } from "@/components/account/password-form";
import { ProfileForm } from "@/components/account/profile-form";

export const metadata = { title: "Mi cuenta" };

export default function AccountPage() {
  return (
    <div className="max-w-2xl space-y-4">
      <ProfileForm />
      <PasswordForm />
    </div>
  );
}
