"use client";

import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/page-header";
import {
  CampaignForm,
  MarketplaceOrderForm,
  ServiceCostForm,
} from "@/components/commercial/registration-forms";

export function CommercialRegistrationPage({ canManageCosts }: { canManageCosts: boolean }) {
  const router = useRouter();
  const returnToDashboard = () => router.push("/dashboard");

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        module="Inteligencia · Marketing"
        title="Registros comerciales"
        description="Captura presupuestos planeados, costos de prestación y órdenes de Marketplace."
        back={{ href: "/dashboard", label: "Dashboard" }}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="max-w-5xl space-y-5">
          <CampaignForm onSaved={returnToDashboard} />
          {canManageCosts && <ServiceCostForm onSaved={returnToDashboard} />}
          <MarketplaceOrderForm onSaved={returnToDashboard} />
        </div>
      </div>
    </div>
  );
}
