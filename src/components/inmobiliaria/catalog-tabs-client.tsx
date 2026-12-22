"use client";

import React, { useState } from "react";
import { Building2, Package } from "lucide-react";
import { PropertiesClient } from "./properties-client";
import { CatalogClient } from "@/components/catalog/catalog-client";

export function CatalogTabsClient() {
  const [activeTab, setActiveTab] = useState<"inmuebles" | "productos">("inmuebles");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 border-b pb-3">
        <div className="ui-tab-list" role="tablist" aria-label="Tipo de catálogo">
          <button
            type="button"
            role="tab"
            id="catalog-inmuebles-tab"
            aria-controls="catalog-inmuebles-panel"
            aria-selected={activeTab === "inmuebles"}
            onClick={() => setActiveTab("inmuebles")}
            className="ui-tab"
          >
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />
            Catálogo Inmobiliario (Casas, Deptos, Terrenos)
          </button>
          <button
            type="button"
            role="tab"
            id="catalog-productos-tab"
            aria-controls="catalog-productos-panel"
            aria-selected={activeTab === "productos"}
            onClick={() => setActiveTab("productos")}
            className="ui-tab"
          >
            <Package className="h-3.5 w-3.5" aria-hidden="true" />
            Inventario / Catálogo de Productos
          </button>
        </div>
      </div>

      {activeTab === "inmuebles" ? (
        <div id="catalog-inmuebles-panel" role="tabpanel" aria-labelledby="catalog-inmuebles-tab" className="flex min-h-0 flex-1 flex-col">
          <PropertiesClient />
        </div>
      ) : (
        <div id="catalog-productos-panel" role="tabpanel" aria-labelledby="catalog-productos-tab" className="flex min-h-0 flex-1 flex-col">
          <CatalogClient />
        </div>
      )}
    </div>
  );
}

