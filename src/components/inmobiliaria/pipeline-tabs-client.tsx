"use client";

import React, { useState } from "react";
import { Kanban, Layers } from "lucide-react";
import { PipelineInmobiliarioClient } from "./pipeline-client";
import { PipelineClient } from "@/components/pipeline/pipeline-client";

export function PipelineTabsClient({ canManageStages }: { canManageStages: boolean }) {
  const [activeTab, setActiveTab] = useState<"inmobiliario" | "clasico">("inmobiliario");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 overflow-x-auto pb-1">
        <div className="ui-tab-list" role="tablist" aria-label="Tipo de pipeline">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "inmobiliario"}
            onClick={() => setActiveTab("inmobiliario")}
            className="ui-tab"
          >
            <Kanban className="h-3.5 w-3.5" aria-hidden="true" />
            Embudo inmobiliario · 7 etapas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "clasico"}
            onClick={() => setActiveTab("clasico")}
            className="ui-tab"
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            Pipeline general
          </button>
        </div>
      </div>

      {activeTab === "inmobiliario" ? (
        <div className="flex min-h-0 flex-1 flex-col" role="tabpanel">
          <PipelineInmobiliarioClient />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col" role="tabpanel">
          <PipelineClient canManageStages={canManageStages} />
        </div>
      )}
    </div>
  );
}

