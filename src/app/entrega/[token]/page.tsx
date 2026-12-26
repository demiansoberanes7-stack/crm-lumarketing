import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeliveryReply } from "@/components/projects/delivery-reply";
import { featureOn } from "@/server/features";
import { publicDelivery } from "@/server/projects/control";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Entrega", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Página del cliente: acepta o pide cambios y, al aceptar, contesta la encuesta. */
export default async function DeliveryPage({ params }: { params: Promise<{ token: string }> }) {
  if (!featureOn("proyectos")) notFound();
  const { token } = await params;
  const delivery = await publicDelivery(token);
  if (!delivery) notFound();
  return (
    <main className="min-h-dvh bg-app px-4 py-8 sm:py-12">
      <article className="mx-auto max-w-lg space-y-5 rounded-xl border bg-card p-5 sm:p-8">
        <header>
          <p className="break-words text-sm font-semibold text-text-2">{delivery.businessName}</p>
          <h1 className="mt-1 break-words text-2xl font-bold">{delivery.title}</h1>
          <p className="mt-1 break-words text-sm text-text-2">{delivery.projectName}</p>
        </header>
        {delivery.note && <p className="whitespace-pre-wrap break-words">{delivery.note}</p>}
        {delivery.link && <a href={delivery.link} target="_blank" rel="noopener noreferrer nofollow" className="flex min-h-12 items-center justify-center rounded-lg border font-semibold">Ver los archivos</a>}
        <DeliveryReply token={token} status={delivery.status} surveyed={delivery.surveyed} />
      </article>
    </main>
  );
}
