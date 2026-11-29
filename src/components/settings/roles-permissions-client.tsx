"use client";

import { useEffect, useState } from "react";

type Miembro = {
  id: string;
  name: string;
  email: string;
  role: string;
};

const PERMISOS = [
  { permiso: "Operación diaria (bandeja, pipeline, clientes)", owner: true, member: true },
  { permiso: "Inventario, cotizaciones y proyectos", owner: true, member: true },
  { permiso: "Rentas y balance", owner: true, member: true },
  { permiso: "Crear y eliminar cuentas del equipo", owner: true, member: false },
  { permiso: "Cambiar credenciales y conexiones", owner: true, member: false },
  { permiso: "Webhooks, diagnóstico y limpieza de datos", owner: true, member: false },
];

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
    <div data-module="roles-permisos">
      {error && <p role="alert">{error}</p>}
      <table data-roles-matrix>
        <thead>
          <tr>
            <th>Permiso</th>
            <th>Owner</th>
            <th>Miembro</th>
          </tr>
        </thead>
        <tbody>
          {PERMISOS.map((fila) => (
            <tr key={fila.permiso}>
              <td>{fila.permiso}</td>
              <td>{fila.owner ? "Sí" : "No"}</td>
              <td>{fila.member ? "Sí" : "No"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div data-roles-miembros>
        {miembros.map((miembro) => (
          <div key={miembro.id} data-member-role={miembro.role}>
            <span>{miembro.name}</span>
            <span>{miembro.email}</span>
            <span>{miembro.role}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
