import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LEGAL_LINKS, LEGAL_UPDATED, isLegalSlug, legalDocument } from "@/lib/legal";
import { getSessionOrNull } from "@/lib/auth/session";
import { isInstanceOwner } from "@/server/auth/on-signup";
import { legalStatus } from "@/server/legal";

export const dynamic = "force-dynamic";
type Params = { params: Promise<{ documento: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { documento } = await params;
  return { title: LEGAL_LINKS.find((item) => item.slug === documento)?.label ?? "Legal", robots: { index: false } };
}

export default async function LegalPage({ params }: Params) {
  const { documento } = await params;
  if (!isLegalSlug(documento)) notFound();
  const { published, company } = await legalStatus();
  if (!published) {
    // Mientras es borrador, solo quien opera la instancia puede leerlo.
    const session = await getSessionOrNull();
    if (!session || session.role !== "owner" || !(await isInstanceOwner(session.userId))) notFound();
  }
  const legal = legalDocument(documento, company);
  return (
    <main className="min-h-dvh bg-app px-4 py-8 sm:py-12">
      <article className="mx-auto max-w-3xl space-y-6 rounded-xl border bg-card p-5 sm:p-10">
        {!published && <p role="status" className="rounded-lg border border-warning-soft bg-warning-tint p-3 text-sm font-semibold text-warning-text">Borrador: solo tú lo ves. Completa lo que está entre corchetes y pide a un abogado que lo revise antes de publicarlo.</p>}
        <header className="space-y-2">
          <h1 className="text-2xl font-bold sm:text-3xl">{legal.title}</h1>
          <p className="text-sm text-text-2">Última actualización: {LEGAL_UPDATED}</p>
          <p className="leading-relaxed">{legal.intro}</p>
        </header>
        {legal.sections.map((section) => (
          <section key={section.title} className="space-y-2">
            <h2 className="text-lg font-bold">{section.title}</h2>
            {section.paragraphs.map((text) => <p key={text} className="leading-relaxed">{text}</p>)}
          </section>
        ))}
        <nav aria-label="Documentos legales" className="flex flex-wrap gap-x-5 border-t pt-4 text-sm font-semibold">
          {LEGAL_LINKS.filter((item) => item.slug !== documento).map((item) => <Link key={item.slug} href={`/legal/${item.slug}`} className="inline-flex min-h-11 items-center underline underline-offset-4">{item.label}</Link>)}
          <Link href="/" className="inline-flex min-h-11 items-center underline underline-offset-4">Volver al CRM</Link>
        </nav>
      </article>
    </main>
  );
}
