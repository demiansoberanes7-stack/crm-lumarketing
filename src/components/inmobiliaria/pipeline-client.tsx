"use client";

import React from "react";
import { PipelineView } from "./modules/PipelineView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function PipelineClientInner() {
  const {
    leads,
    pipelineStages,
    leadsLoading,
    leadsError,
    refreshLeads,
    loadLeadDetail,
    properties,
    advisors,
    activeRole,
    activeAdvisor,
    rolePermissions,
    onMoveLeadStage,
    onAddLeadNote,
    onAssignAdvisor,
    onCreateLead,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <PipelineView
        leads={leads}
        stages={pipelineStages}
        loading={leadsLoading}
        error={leadsError}
        onRefresh={refreshLeads}
        onLoadDetail={loadLeadDetail}
        properties={properties}
        advisors={advisors}
        activeRole={activeRole}
        activeAdvisor={activeAdvisor}
        rolePermissions={rolePermissions}
        onMoveStage={onMoveLeadStage}
        onAddNote={onAddLeadNote}
        onAssignAdvisor={onAssignAdvisor}
        onCreateLead={onCreateLead}
      />
    </div>
  );
}

export function PipelineInmobiliarioClient() {
  return (
    <InmobiliariaProvider>
      <PipelineClientInner />
    </InmobiliariaProvider>
  );
}

