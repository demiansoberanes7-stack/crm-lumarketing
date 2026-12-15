"use client";

import { DashboardClient } from "./dashboard-client";

export function DashboardHome({ userName, organizationId }: { userName: string; organizationId: string }) {
  return (
    <div data-dashboard-home className="flex h-full min-h-0 flex-col">
      <section className="min-h-0 flex-1 overflow-hidden">
        <DashboardClient userName={userName} organizationId={organizationId} />
      </section>
    </div>
  );
}
