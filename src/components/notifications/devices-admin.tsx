"use client";

import { useCallback, useEffect, useState } from "react";
import { DataFields } from "@/components/ui/data-fields";
import { LoadError } from "@/components/load-error";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { confirmAction } from "@/components/ui/confirm";
import type { PushDevice } from "@/lib/notifications/push";
import { request, when } from "./api";
import { MyDevices } from "./my-devices";
import { Loading } from "@/components/ui/loading";

type Data = {
  days: number;
  devices: (PushDevice & { userName: string })[];
  channels: { channel: string; status: string; total: number; retries: number; seconds: number | null }[];
  notifications: { created: number; read: number; opened: number };
};
const CHANNELS: Record<string, string> = { crm: "Campana", email: "Correo", push: "Celular y computadora" };

/** Quién recibe avisos en su aparato y qué tan bien salen. */
export function DevicesAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    const result = await request<Data>("/api/settings/notifications/devices");
    if (result.ok) { setData(result.data); setError(""); } else setError(result.message);
  }, []);
  useEffect(() => { void load(); }, [load]);

  async function revoke(device: Data["devices"][number]) {
    if (!(await confirmAction({ title: "¿Quitar este dispositivo?", description: `${device.userName} dejará de recibir avisos en ${device.system} · ${device.browser}. Podrá activarlos otra vez.`, confirmLabel: "Quitar", tone: "danger" }))) return;
    const result = await request(`/api/settings/notifications/devices/${device.id}`, "DELETE");
    if (!result.ok) setError(result.message); else await load();
  }

  if (!data) return error ? <LoadError message={error} onRetry={() => void load()} /> : <Loading kind="list" rows={4} label="Cargando…" />;
  const sum = (channel: string, ...status: string[]) => data.channels.filter((row) => row.channel === channel && status.includes(row.status)).reduce((total, row) => total + row.total, 0);
  const retries = (channel: string) => data.channels.filter((row) => row.channel === channel).reduce((total, row) => total + row.retries, 0);
  const { created, read, opened } = data.notifications;
  return (
    <div className="space-y-6">
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <MyDevices onChange={() => void load()} />
      <section aria-label="Dispositivos del equipo">
        <h3 className="mb-2 font-semibold">Dispositivos del equipo <span className="font-normal text-text-2">{data.devices.length}</span></h3>
        {data.devices.length === 0 ? <p className="rounded-lg border border-dashed p-6 text-center text-sm text-text-2">Nadie ha activado avisos en su celular. Cada persona lo hace en el suyo, con los pasos de arriba, desde la campana → Notificaciones → Mis dispositivos.</p> : (
          <ul className="divide-y rounded-lg border bg-card">{data.devices.map((device) => (
            <li key={device.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{device.userName}</p>
                <DataFields layout="lines" className="mt-0.5" items={[
                  { label: "Equipo", value: `${device.system}, ${device.browser}` },
                  { label: "Visto", value: when(device.lastSeenAt) },
                  device.lastAcceptedAt && { label: "Último aviso", value: when(device.lastAcceptedAt) },
                ]} />
              </div>
              <Badge variant={device.status === "activa" ? "success" : "secondary"}>{device.status === "activa" ? "Activo" : "Vencido"}</Badge>
              <Button variant="ghost" size="sm" className="min-h-11" onClick={() => void revoke(device)}>Quitar</Button>
            </li>
          ))}</ul>
        )}
      </section>
      <section aria-label="Cifras">
        <h3 className="font-semibold">Últimos {data.days} días</h3>
        <DataFields className="mt-2" columns={3} items={[
          { label: "Avisos creados", value: created },
          { label: "Leídos en el CRM", value: read },
          { label: "Abiertos en celular", value: opened },
        ]} />
        <ul className="mt-2 divide-y rounded-lg border bg-card text-sm sm:hidden">{Object.entries(CHANNELS).map(([key, label]) => (
          <li key={key} className="p-3">
            <p className="font-semibold">{label}</p>
            <DataFields className="mt-1.5" columns={3} items={[
              { label: "Aceptados", value: sum(key, "SENT") },
              { label: "Con error", value: sum(key, "FAILED") },
              { label: "En espera", value: sum(key, "PENDING", "PROCESSING", "RETRYING") },
              { label: "No enviados", value: sum(key, "CANCELLED") },
              { label: "Reintentos", value: retries(key) },
            ]} />
          </li>
        ))}</ul>
        <div className="mt-2 hidden overflow-x-auto rounded-lg border bg-card sm:block">
          <table className="w-full text-left text-sm">
            <thead className="border-b text-text-2"><tr>{["Canal", "Aceptados", "Con error", "En espera", "No enviados", "Reintentos"].map((title) => <th key={title} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">{title}</th>)}</tr></thead>
            <tbody className="divide-y tabular-nums">{Object.entries(CHANNELS).map(([key, label]) => (
              <tr key={key}><th scope="row" className="whitespace-nowrap px-3 py-2 font-semibold">{label}</th>
                <td className="px-3">{sum(key, "SENT")}</td><td className="px-3">{sum(key, "FAILED")}</td><td className="px-3">{sum(key, "PENDING", "PROCESSING", "RETRYING")}</td><td className="px-3">{sum(key, "CANCELLED")}</td>
                <td className="px-3">{retries(key)}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-text-2">«Aceptados» quiere decir que Apple, Google o el servidor de correo lo recibieron. Si sonó o se vio no se puede saber.</p>
      </section>
    </div>
  );
}
