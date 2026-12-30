import { AssistantAccess } from "@/components/account/assistant-access";
import { PasswordForm } from "@/components/account/password-form";
import { ProfileForm } from "@/components/account/profile-form";

import { mcpEnabled } from "@/server/mcp/oauth";

export const metadata = { title: "Mi cuenta" };

export default function AccountPage() {
  return (
    <div className="max-w-2xl space-y-4">
      <ProfileForm />
      <PasswordForm />
      {mcpEnabled() && <AssistantAccess />}
    </div>
  );
}
