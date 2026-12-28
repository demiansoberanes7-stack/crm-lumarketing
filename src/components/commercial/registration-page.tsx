"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Megaphone, ShoppingBag, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { RegisterOptions, type RegisterOption } from "@/components/ui/register-options";
import { PageHeader } from "@/components/page-header";
import {
  CampaignForm,
  MarketplaceOrderForm,
  ServiceCostForm,
} from "@/components/commercial/registration-forms";

type Kind = "campana" | "costo" | "venta";
const OPTIONS: RegisterOption<Kind>[] = [
  { id: "campana", icon: Megaphone, label: "Campaña", description: "Cuánto piensas invertir en publicidad." },
  { id: "costo", icon: Wrench, label: "Costo de un servicio", description: "Lo que te cuesta prestarlo." },
  { id: "venta", icon: ShoppingBag, label: "Venta de Marketplace", description: "Una orden que ya se vendió." },
];

export function CommercialRegistrationPage({ canManageCosts }: { canManageCosts: boolean }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind | null>(null);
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
          {kind === null ? (
            <section aria-label="Qué quieres registrar" className="max-w-md space-y-3">
              <h2 className="text-lg font-semibold">¿Qué quieres registrar?</h2>
              <RegisterOptions options={OPTIONS.filter((option) => option.id !== "costo" || canManageCosts)} onPick={setKind} />
            </section>
          ) : (
            <>
              <Button variant="outline" className="h-11" onClick={() => setKind(null)}><ArrowLeft className="h-4 w-4" aria-hidden /> Registrar otra cosa</Button>
              {kind === "campana" && <CampaignForm onSaved={returnToDashboard} />}
              {kind === "costo" && <ServiceCostForm onSaved={returnToDashboard} />}
              {kind === "venta" && <MarketplaceOrderForm onSaved={returnToDashboard} />}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
