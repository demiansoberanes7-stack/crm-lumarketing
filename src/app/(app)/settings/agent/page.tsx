import { AgentClient } from "@/components/agent/agent-client";
import { AiUsageCard } from "@/components/agent/ai-usage-card";

export const dynamic = "force-dynamic";

export default function AgentSettingsPage() {
  return <><AgentClient /><AiUsageCard /></>;
}
