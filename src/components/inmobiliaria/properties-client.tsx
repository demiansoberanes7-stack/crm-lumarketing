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
    selectedProperty,
    setSelectedProperty,
    formModalOpen,
    setFormModalOpen,
    editingProperty,
    setEditingProperty,
    onSaveProperty,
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

