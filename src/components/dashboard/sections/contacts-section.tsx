"use client";

import { Users } from "lucide-react";
import { KpiCard, formatPercent } from "../kpi-card";
import { PieChartCard } from "../charts";
import { ChartCard } from "../chart-card";

interface Props {
  data: {
    total: number; active: number; newThisPeriod: number; activityRate: number | null;
    bySource: { name: string; count: number }[];
  };
}

export function ContactsSection({ data }: Props) {
  return (
    <section>
      <h2 className="mb-3 text-sm font-semibold text-muted-foreground flex items-center gap-2">
        <Users className="h-4 w-4" /> Clientes
      </h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 mb-4">
        <KpiCard title="Total" value={data.total} icon={<Users />} />
        <KpiCard title="Activos (con proyecto)" value={data.active} />
        <KpiCard title="Nuevos clientes" value={data.newThisPeriod} subtitle="convertidos en el período" />
        <KpiCard title="Clientes con proyecto activo" value={formatPercent(data.activityRate)} subtitle="Sobre clientes no archivados" />
      </div>
      {data.bySource.length > 0 && (
        <ChartCard title="Origen de clientes">
          <PieChartCard data={data.bySource} nameKey="name" valueKey="count" inner />
        </ChartCard>
      )}
    </section>
  );
}
