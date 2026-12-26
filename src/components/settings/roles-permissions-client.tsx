"use client";

import { useEffect, useState } from "react";
import { ContactAvatar } from "@/components/avatar";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Miembro = {
  id: string;
  name: string;
  email: string;
  role: string;
};

const PERMISOS = [
  { permiso: "Operación diaria (el asesor solo ve lo que tiene asignado)", owner: true, admin: true, member: true },
  { permiso: "Inventario, cotizaciones y proyectos", owner: true, admin: true, member: true },
  { permiso: "Crédito y balance", owner: true, admin: true, member: true },
  { permiso: "Crear cuentas y administrar roles del equipo", owner: true, admin: true, member: false },
  { permiso: "Nombrar administradores", owner: true, admin: true, member: false },
  { permiso: "Quitar el cargo de administrador", owner: true, admin: false, member: false },
  { permiso: "Eliminar cuentas del equipo", owner: true, admin: true, member: false },
  { permiso: "Datos y marca de la empresa", owner: true, admin: true, member: false },
  { permiso: "Cambiar credenciales y conexiones", owner: true, admin: false, member: false },
  { permiso: "Webhooks, diagnóstico y limpieza de datos", owner: true, admin: false, member: false },
];

function PermisoBadge({ value }: { value: boolean }) {
  return (
    <Badge variant={value ? "success" : "secondary"}>
      {value ? "Sí" : "No"}
    </Badge>
  );
}

export function RolesPermissionsClient() {
  const [miembros, setMiembros] = useState<Miembro[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/settings/team").catch(() => null);
      if (!res?.ok) {
        setError("No se pudo leer la lista de roles.");
        return;
      }
      const data = (await res.json()) as { members: Miembro[] };
      setMiembros(data.members ?? []);
    })();
  }, []);

  return (
    <div data-module="roles-permisos" className="space-y-4">
      {error && (
        <p role="alert" className="rounded-md border border-danger-soft bg-danger-tint p-3 text-sm text-danger-text">
          {error}
        </p>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Matriz de permisos</CardTitle>
          <CardDescription>
            Los permisos se derivan del rol de la membresía: propietario, administrador o miembro.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
          <table data-roles-matrix className="w-full text-sm">
            <thead className="kicker text-left">
              <tr>
                <th className="sticky left-0 bg-card py-2 pr-3 font-medium">Permiso</th>
                <th className="py-2 pr-3 font-medium"><span className="sm:hidden">Dueño</span><span className="max-sm:hidden">Propietario</span></th>
                <th className="py-2 pr-3 font-medium"><span className="sm:hidden">Admin</span><span className="max-sm:hidden">Administrador</span></th>
                <th className="py-2 font-medium">Miembro</th>
              </tr>
            </thead>
            <tbody>
              {PERMISOS.map((fila) => (
                <tr key={fila.permiso} className="border-t align-top">
                  <td className="sticky left-0 min-w-32 bg-card py-2 pr-3">{fila.permiso}</td>
                  <td className="py-2 pr-3"><PermisoBadge value={fila.owner} /></td>
                  <td className="py-2 pr-3"><PermisoBadge value={fila.admin} /></td>
                  <td className="py-2"><PermisoBadge value={fila.member} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Miembros del equipo</CardTitle>
          <CardDescription>
            Cada cuenta pertenece a este negocio y hereda los permisos de su rol.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div data-roles-miembros className="space-y-2">
            {miembros.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin miembros registrados.</p>
            ) : (
              miembros.map((miembro) => (
                <div
                  key={miembro.id}
                  data-member-role={miembro.role}
                  className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <ContactAvatar name={miembro.name} seed={miembro.id} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{miembro.name}</p>
                      <p className="truncate text-xs text-muted-foreground">{miembro.email}</p>
                    </div>
                  </div>
                  <Badge variant={miembro.role === "owner" ? "default" : miembro.role === "admin" ? "outline" : "secondary"}>
                    {miembro.role === "owner" ? "Propietario" : miembro.role === "admin" ? "Administrador" : "Miembro"}
                  </Badge>
                </div>
              ))
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
