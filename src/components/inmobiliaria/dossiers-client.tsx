"use client";

import React from "react";
import { DossiersView } from "./modules/DossiersView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function DossiersClientInner() {
  const {
    dossiers,
    dossiersLoading,
    dossiersError,
    refreshDossiers,
    properties,
    contracts,
    leads,
    advisors,
    activeRole,
    activeAdvisorId,
    onCreateDossier,
    onUpdateDocumentStatus,
    onAddDocument,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <DossiersView
        dossiers={dossiers}
        dossiersLoading={dossiersLoading}
        dossiersError={dossiersError}
        refreshDossiers={refreshDossiers}
        properties={properties}
        contracts={contracts}
        leads={leads}
        advisors={advisors}
        activeRole={activeRole}
        activeAdvisorId={activeAdvisorId}
        onCreateDossier={onCreateDossier}
        onUpdateDocumentStatus={onUpdateDocumentStatus}
        onAddDocument={onAddDocument}
      />
    </div>
  );
}

export function DossiersClient() {
  return (
    <InmobiliariaProvider>
      <DossiersClientInner />
    </InmobiliariaProvider>
  );
}
