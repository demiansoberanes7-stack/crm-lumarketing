import { describe, expect, it } from "vitest";
import { fallbackActIntent, limpiarNombre, limpiarTelefono, nombreEscrito, pickByName, pickContact } from "@/server/inicio/commands";

describe("limpieza de intenciones desde Inicio", () => {
  it("extrae solo el nombre del pedido escrito", () => {
    expect(limpiarNombre("otro prospecto se llama alex marin con numero 6645736947"))
      .toBe("alex marin");
    expect(limpiarNombre("crear contacto Juan Pérez")).toBe("Juan Pérez");
  });

  it("normaliza teléfonos mexicanos a dígitos con código de país", () => {
    expect(limpiarTelefono("6645736947")).toBe("526645736947");
    expect(limpiarTelefono("66645736947")).toBe("526645736947");
    expect(limpiarTelefono("+52 664 573 6947")).toBe("526645736947");
    expect(limpiarTelefono(undefined)).toBeUndefined();
  });
});

describe("elegir registros desde Inicio sin adivinar", () => {
  const contacts = [
    { name: "María", phone: "526641110001" },
    { name: "María López", phone: "526641110002" },
    { name: "Juan Pérez", phone: "526641110003" },
  ];

  it("no elige a nadie si falta el nombre", () => {
    expect(pickContact(contacts, "").kind).toBe("none");
    expect(pickByName(contacts, "  ").kind).toBe("none");
  });

  it("pide aclarar cuando varios comparten el nombre", () => {
    expect(pickContact(contacts, "maria").kind).toBe("many");
  });

  it("acepta nombre completo sin acentos, nombre único y teléfono", () => {
    expect(pickContact(contacts, "maria lopez")).toMatchObject({ kind: "one", row: { name: "María López" } });
    expect(pickContact(contacts, "juan")).toMatchObject({ kind: "one", row: { name: "Juan Pérez" } });
    expect(pickContact(contacts, "664 111 0001")).toMatchObject({ kind: "one", row: { name: "María" } });
  });

  it("«Interesado» no se confunde con «No interesado»", () => {
    const stages = [{ name: "No interesado" }, { name: "Interesado" }];
    expect(pickByName(stages, "interesado")).toEqual({ kind: "one", row: { name: "Interesado" } });
  });

  it("solo vale un cliente que la persona escribió", () => {
    expect(nombreEscrito("cambia el estatus a perdido", "Juan Pérez")).toBe(false);
    expect(nombreEscrito("mueve a juan perez a Interesado", "Juan Pérez")).toBe(true);
  });

  it("sin IA solo entiende órdenes que nombran al cliente", () => {
    expect(fallbackActIntent("mueve a Juan Pérez a No interesado"))
      .toEqual({ action: "mover_etapa", contacto: "Juan Pérez", etapa: "No interesado" });
    expect(fallbackActIntent("marca a Juan como perdido"))
      .toEqual({ action: "cambiar_estatus", contacto: "Juan", estatus: "perdido" });
    expect(fallbackActIntent("agrega nota a Juan Pérez: no paga"))
      .toEqual({ action: "agregar_nota", contacto: "Juan Pérez", nota: "no paga" });
    expect(fallbackActIntent("cambia el estatus a perdido")?.contacto).toBeUndefined();
  });
});
