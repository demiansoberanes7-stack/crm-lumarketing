"use client";

import React from "react";
import { PropertiesView } from "./modules/PropertiesView";
import { InmobiliariaBanner } from "./inmobiliaria-banner";
import { InmobiliariaProvider, useInmobiliaria } from "./inmobiliaria-context";

function PropertiesClientInner() {
  const {
    properties,
    advisors,
    leads,
    visits,
    activeRole,
    activeAdvisorId,
    rolePermissions,
    sessionReady,
    propertiesLoading,
    propertiesError,
    parties,
    partiesLoading,
    selectedProperty,
    setSelectedProperty,
    formModalOpen,
    setFormModalOpen,
    editingProperty,
    setEditingProperty,
    onSaveProperty,
    onDeletePhoto,
    onAssignOwner,
    onRemoveOwner,
    onCreateParty,
    refreshProperties,
    pushToast,
  } = useInmobiliaria();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InmobiliariaBanner />
      <PropertiesView
        properties={properties}
        advisors={advisors}
        leads={leads}
        visits={visits}
        activeRole={activeRole}
        activeAdvisorId={activeAdvisorId}
        rolePermissions={rolePermissions}
        sessionReady={sessionReady}
        propertiesLoading={propertiesLoading}
        propertiesError={propertiesError}
        parties={parties}
        partiesLoading={partiesLoading}
        selectedProperty={selectedProperty}
        onSelectProperty={setSelectedProperty}
        formModalOpen={formModalOpen}
        editingProperty={editingProperty}
        onOpenCreateForm={() => {
          setEditingProperty(null);
          setFormModalOpen(true);
        }}
        onOpenEditForm={(prop) => {
          setEditingProperty(prop);
          setFormModalOpen(true);
        }}
        onCloseFormModal={() => {
          setFormModalOpen(false);
          setEditingProperty(null);
        }}
        onSaveProperty={onSaveProperty}
        onDeletePhoto={onDeletePhoto}
        onAssignOwner={onAssignOwner}
        onRemoveOwner={onRemoveOwner}
        onCreateParty={onCreateParty}
        onRefreshProperties={refreshProperties}
        onNotify={pushToast}
      />
    </div>
  );
}

export function PropertiesClient() {
  return (
    <InmobiliariaProvider>
      <PropertiesClientInner />
    </InmobiliariaProvider>
  );
}

