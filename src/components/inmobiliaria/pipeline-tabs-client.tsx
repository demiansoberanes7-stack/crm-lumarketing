"use client";

import React, { useState } from "react";
import { Kanban, Layers } from "lucide-react";
import { PipelineInmobiliarioClient } from "./pipeline-client";
import { PipelineClient } from "@/components/pipeline/pipeline-client";

export function PipelineTabsClient() {
  const [activeTab, setActiveTab] = useState<"inmobiliario" | "clasico">("inmobiliario");

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-4 flex items-center justify-between border-b pb-3">
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={() => setActiveTab("inmobiliario")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "inmobiliario"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <Kanban className="h-3.5 w-3.5" />
            Embudo Inmobiliario Lumark (7 Etapas)
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("clasico")}
            className={`inline-flex items-center gap-2 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === "clasico"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Pipeline General (Dnd-Kit)
          </button>
        </div>
      </div>

      {activeTab === "inmobiliario" ? (
        <PipelineInmobiliarioClient />
      ) : (
        <PipelineClient />
      )}
    </div>
  );
}

