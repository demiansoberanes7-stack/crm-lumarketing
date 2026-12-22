import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default function WordPressPanelCrmSettingsPage(): never {
  redirect("/settings/integrations");
}
