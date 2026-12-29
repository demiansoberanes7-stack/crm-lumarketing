"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LoadError } from "@/components/load-error";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ADVISOR_SETTINGS_MODULES, DEVICE_OPTIONS, EMPTY_NAV_PREFERENCES, ROLE_VISIBILITY_OPTIONS, navSectionsFor, type NavDevice, type NavPreferences, type NavRoleVisibility } from "@/config/nav";
import { CHANNEL_LABEL, INBOX_TABS, type Channel, type InboxTab } from "@/lib/channels";
import { MAIL_SIGNAL } from "@/components/use-unread-count";
import { confirmAction } from "@/components/ui/confirm";

export function ModulesSettingsClient({ agenda, ads, availableChannels }: { agenda: boolean; ads: boolean; availableChannels: Channel[] }) {
  const router = useRouter();
  const [preferences, setPreferences] = useState<NavPreferences>(EMPTY_NAV_PREFERENCES);
  const [loaded, setLoaded] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  // Guardar encima de una lectura fallida volvería a mostrar a los asesores
  // módulos que el propietario había restringido.
  const load = useCallback(async () => {
    setLoadFailed(false);
    const response = await fetch("/api/settings/modules").catch(() => null);
    const data = response?.ok
      ? await response.json().catch(() => null) as { preferences?: NavPreferences } | null
      : null;
    if (!data?.preferences) {
      setLoadFailed(true);
      return;
    }
    setPreferences(data.preferences);
    setLoaded(true);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const sections = useMemo(() => navSectionsFor({ agenda: true }), []);

  function setVisible(href: string, visible: boolean) {
    setPreferences((current) => ({
      ...current,
      hidden: visible
        ? current.hidden.filter((item) => item !== href)
        : [...new Set([...current.hidden, href])],
    }));
    setSaved(false);
  }

  function setInboxChannelVisible(channel: InboxTab, visible: boolean) {
    setPreferences((current) => ({
      ...current,
      hiddenInboxChannels: visible
        ? current.hiddenInboxChannels.filter((item) => item !== channel)
        : [...new Set([...current.hiddenInboxChannels, channel])],
    }));
    setSaved(false);
  }

  function setModuleLabel(href: string, label: string, defaultLabel: string) {
    setPreferences((current) => {
      const labels = { ...current.labels };
      if (!label.trim() || label.trim() === defaultLabel) delete labels[href];
      else labels[href] = label.slice(0, 60);
      return { ...current, labels };
    });
    setSaved(false);
  }

  function setRoleVisibility(href: string, visibility: NavRoleVisibility) {
    setPreferences((current) => {
      const roleVisibility = { ...current.roleVisibility };
      if (visibility === "all") delete roleVisibility[href];
      else roleVisibility[href] = visibility;
      return { ...current, roleVisibility };
    });
    setSaved(false);
  }

  function setDevice(href: string, device: NavDevice | "both") {
    setPreferences((current) => {
      const devices = { ...current.devices };
      if (device === "both") delete devices[href];
      else devices[href] = device;
      return { ...current, devices };
    });
    setSaved(false);
  }

  function setAdvisorModuleEnabled(href: string, enabled: boolean) {
    setPreferences((current) => ({
      ...current,
      hidden: enabled ? current.hidden.filter((item) => item !== href) : current.hidden,
      roleVisibility: { ...current.roleVisibility, [href]: enabled ? "member" : "admin" },
    }));
    setSaved(false);
  }

  async function save(next = preferences) {
    setSaving(true);
    setError("");
    setSaved(false);
    const response = await fetch("/api/settings/modules", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => null);
    setSaving(false);
    if (!response?.ok) {
      const data = await response?.json().catch(() => null) as { error?: { message?: string } } | null;
      setError(data?.error?.message ?? "No se pudieron guardar los módulos.");
      return;
    }
    setSaved(true);
    window.dispatchEvent(new Event(MAIL_SIGNAL));
    router.refresh();
  }

  async function reset() {
    if (!(await confirmAction({ title: "¿Restablecer el menú?", description: "Se perderán los nombres, los módulos ocultos, los dispositivos y los permisos por rol que configuraste.", confirmLabel: "Restablecer", tone: "danger" }))) return;
    setPreferences(EMPTY_NAV_PREFERENCES);
    setSaved(false);
    void save(EMPTY_NAV_PREFERENCES);
  }

  if (loadFailed) return <LoadError message="No se pudo cargar la configuración de módulos." onRetry={() => void load()} />;

  return (
    <div className="max-w-4xl space-y-5">
      <div>
        <h2 className="text-lg font-semibold">Módulos del panel</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Elige qué módulos aparecen en el menú, personaliza sus nombres y decide si los ven todos, solo administradores o solo miembros. Los módulos restringidos tampoco se pueden abrir escribiendo la URL.
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          También puedes elegir si cada módulo sale en el celular, en el escritorio o en los dos. Las tabletas cuentan como escritorio. Esto solo acomoda el menú: el módulo sigue disponible en ambos.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Etiquetas del menú</CardTitle>
          <CardDescription>Oculta los rótulos de grupo —por ejemplo, Comercial o Trabajo— para dejar solo los módulos.</CardDescription>
        </CardHeader>
        <CardContent>
          <label className="flex cursor-pointer items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              checked={preferences.hideSectionLabels}
              disabled={!loaded}
              onChange={(event) => {
                setPreferences((current) => ({ ...current, hideSectionLabels: event.target.checked }));
                setSaved(false);
              }}
              className="h-4 w-4 accent-primary"
            />
            Ocultar etiquetas de sección
          </label>
        </CardContent>
      </Card>

      <Card id="canales-bandeja">
        <CardHeader>
          <CardTitle className="text-sm">Canales visibles en Bandeja</CardTitle>
          <CardDescription>Elige qué canales ve tu equipo en Bandeja. Ocultar un canal también oculta sus conversaciones; no desconecta la cuenta ni detiene la recepción de mensajes.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {INBOX_TABS.map((channel) => {
              const available = channel === "email" || availableChannels.includes(channel);
              const visible = !preferences.hiddenInboxChannels.includes(channel);
              return (
                <label key={channel} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={visible}
                    disabled={!loaded}
                    onChange={(event) => setInboxChannelVisible(channel, event.target.checked)}
                    className="h-4 w-4 accent-primary"
                  />
                  <span className={available ? "" : "text-muted-foreground"}>
                    {channel === "email" ? "Correo" : CHANNEL_LABEL[channel]}{available ? "" : " · apagado en el despliegue"}
                  </span>
                </label>
              );
            })}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-4">
        {sections.map((section) => (
          <Card key={section.id}>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">{section.label ?? "Módulos generales"}</CardTitle>
            </CardHeader>
            <CardContent className="divide-y">
              {section.items.map((item) => {
                const locked = item.href === "/settings";
                const unavailable = (item.agendaOnly && !agenda) || (item.adsOnly && !ads);
                const visible = locked || !preferences.hidden.includes(item.href);
                const adminOnly = item.adminOnly || item.ownerOnly;
                const visibility = locked ? "all" : adminOnly ? "admin" : preferences.roleVisibility[item.href] ?? "all";
                return (
                  <div key={item.href} className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(140px,190px)_minmax(150px,180px)_minmax(150px,180px)] sm:items-center">
                    <label className="flex min-w-0 items-start gap-3">
                      <input
                        type="checkbox"
                        checked={visible}
                        disabled={locked || unavailable || !loaded}
                        onChange={(event) => setVisible(item.href, event.target.checked)}
                        className="mt-1 h-4 w-4 shrink-0 accent-primary"
                        aria-label={`Mostrar ${item.label}`}
                      />
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{item.label}</span>
                        <span className="block text-xs text-muted-foreground">
                          {locked ? "Siempre visible para poder volver a esta configuración." : unavailable ? "No disponible en esta instancia." : item.href}
                        </span>
                      </span>
                    </label>
                    <Input
                      aria-label={`Nombre del módulo ${item.label}`}
                      value={preferences.labels[item.href] ?? item.label}
                      maxLength={60}
                      disabled={!loaded}
                      onChange={(event) => setModuleLabel(item.href, event.target.value, item.label)}
                      placeholder={item.label}
                    />
                    <select
                      aria-label={`Visibilidad de ${item.label}`}
                      value={visibility}
                      disabled={locked || adminOnly || unavailable || !loaded}
                      onChange={(event) => setRoleVisibility(item.href, event.target.value as NavRoleVisibility)}
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-60"
                    >
                      {ROLE_VISIBILITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                    <select
                      aria-label={`Dispositivo de ${item.label}`}
                      value={preferences.devices[item.href] ?? "both"}
                      disabled={locked || !visible || unavailable || !loaded}
                      onChange={(event) => setDevice(item.href, event.target.value as NavDevice | "both")}
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm disabled:opacity-60"
                    >
                      {DEVICE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </select>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Configuración disponible para asesores</CardTitle>
          <CardDescription>Activa cada pestaña para miembros y asesores. Solo aparecerá cuando el rol autorizado la tenga habilitada.</CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {ADVISOR_SETTINGS_MODULES.map((item) => {
            const available = !item.agendaOnly || agenda;
            const visibility = preferences.roleVisibility[item.href] ?? "admin";
            const enabledForAdvisors = !preferences.hidden.includes(item.href) && visibility !== "admin";
            return <div key={item.href} className="grid gap-3 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(150px,220px)_minmax(150px,190px)] sm:items-center">
              <label className="flex min-w-0 items-start gap-3">
                <input type="checkbox" checked={enabledForAdvisors} disabled={!available || !loaded} onChange={(event) => setAdvisorModuleEnabled(item.href, event.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-primary" aria-label={`Habilitar ${item.label} para asesores`} />
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{item.label}</span><span className="block text-xs text-muted-foreground">{available ? item.href : "No disponible en esta instancia."}</span></span>
              </label>
              <span className="text-xs text-muted-foreground sm:col-span-2">{enabledForAdvisors ? "Visible para asesores al guardar." : "Actualmente solo administración puede abrirlo."}</span>
            </div>;
          })}
        </CardContent>
      </Card>

      {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
      {saved && <p role="status" className="text-sm text-success-text">Configuración guardada.</p>}
      <div className="flex flex-wrap justify-end gap-2 border-t pt-4">
        <Button variant="ghost" disabled={saving || !loaded} onClick={reset}>Restablecer menú</Button>
        <Button disabled={saving || !loaded} onClick={() => void save()}>{saving ? "Guardando…" : "Guardar cambios"}</Button>
      </div>
    </div>
  );
}
