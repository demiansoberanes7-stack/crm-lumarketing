"use client";

import React, { useState } from "react";
import { Building2, Package } from "lucide-react";
import { PropertiesClient } from "./properties-client";
import { CatalogClient } from "@/components/catalog/catalog-client";

export function CatalogTabsClient() {
  const [activeTab, setActiveTab] = useState<"inmuebles" | "productos">("inmuebles");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex items-center justify-between border-b pb-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab("inmuebles")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "inmuebles"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <Building2 className="h-3.5 w-3.5" />
            Catálogo Inmobiliario (Casas, Deptos, Terrenos)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("productos")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "productos"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <Package className="h-3.5 w-3.5" />
            Inventario / Catálogo de Productos
          </button>
        </div>
      </div>

      {activeTab === "inmuebles" ? (
        <PropertiesClient />
      ) : (
        <CatalogClient />
      )}
    </div>
  );
}

