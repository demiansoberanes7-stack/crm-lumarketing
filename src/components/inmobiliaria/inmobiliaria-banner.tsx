"use client";

import React from "react";
import { Shield, ShieldAlert, RefreshCw } from "lucide-react";
import { useInmobiliaria } from "./inmobiliaria-context";

export function InmobiliariaBanner() {
  const {
    activeRole,
    setActiveRole,
    advisors,
    activeAdvisorId,
    setActiveAdvisorId,
    activeAdvisor,
    onResetDemo,
  } = useInmobiliaria();

  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50/90 p-3 text-xs dark:border-slate-800 dark:bg-slate-900/60">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold text-slate-700 dark:text-slate-200">
          Simulador de Rol:
        </span>

        {/* Botones de rol */}
        <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 shadow-xs dark:border-slate-700 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => setActiveRole("administrador")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
              activeRole === "administrador"
                ? "bg-blue-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <Shield className="h-3.5 w-3.5" />
            Administrador
          </button>
          <button
            type="button"
            onClick={() => setActiveRole("asesor")}
            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 font-medium transition-colors ${
              activeRole === "asesor"
                ? "bg-emerald-600 text-white shadow-xs"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
            }`}
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Asesor Inmobiliario
          </button>
        </div>

        {/* Selector de Asesor activo cuando está en rol asesor */}
        {activeRole === "asesor" && (
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400">Asesor:</span>
            <select
              value={activeAdvisorId}
              onChange={(e) => setActiveAdvisorId(e.target.value)}
              className="h-7 rounded-md border border-slate-200 bg-white px-2 py-0 text-xs font-medium text-slate-800 focus:outline-none focus:ring-1 focus:ring-emerald-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {advisors
                .filter((a) => a.role === "asesor")
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.zone})
                  </option>
                ))}
            </select>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3">
        <span className="hidden text-slate-500 sm:inline dark:text-slate-400">
          Actuando como: <strong className="text-slate-800 dark:text-slate-200">{activeAdvisor.name}</strong> ({activeRole})
        </span>
        <button
          type="button"
          onClick={onResetDemo}
          title="Restablecer datos demo"
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
        >
          <RefreshCw className="h-3 w-3" />
          <span className="hidden sm:inline">Reset Demo</span>
        </button>
      </div>
    </div>
  );
}
