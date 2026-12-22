import { notFound } from "next/navigation";
import { GlobalChannelClient } from "@/components/settings/global-channel-client";
import { requireSession } from "@/lib/auth/session";
import { isPrimaryInstanceAdmin } from "@/server/global-channel/access";
import { globalChannelEnabled } from "@/server/global-channel/flag";

export const dynamic = "force-dynamic";

export default async function GlobalChannelPage() {
  const session = await requireSession();
  if (!globalChannelEnabled() || !(await isPrimaryInstanceAdmin(session))) notFound();
  return <GlobalChannelClient />;
}
