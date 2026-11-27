"use client";

import React from "react";
import { DossiersView } from "./modules/DossiersView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function DossiersClientInner() {
  const {
    dossiers,
    activeRole,
    activeAdvisorId,
    onUpdateDocumentStatus,
    onAddDocument,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <DossiersView
        dossiers={dossiers}
        activeRole={activeRole}
        activeAdvisorId={activeAdvisorId}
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

