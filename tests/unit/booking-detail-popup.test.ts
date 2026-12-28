import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const root = path.resolve(import.meta.dirname, "..", "..");
const read = (...parts: string[]) => readFileSync(path.join(root, ...parts), "utf8");

describe("detalle de citas desde el calendario", () => {
  it("abre el detalle en popup y conserva las acciones de gestión", () => {
    const client = read("src", "components", "bookings", "bookings-client.tsx");
    const detail = read("src", "components", "agenda", "booking-detail.tsx");
    expect(client).toContain('role="dialog"');
    expect(client).toContain("onDelete={() => deleteBookingById(selected.id)}");
    // Cada dato se edita en su renglón y viaja solo: sin formulario repetido.
    expect(detail).not.toContain("Guardar cambios");
    expect(detail).toContain("<EditableField");
    expect(detail).toContain("<ContactPicker");
    expect(detail).toContain("<MemberPicker");
    expect(detail).toContain("update(partyFields(id))");
    expect(detail).toContain("update({ userId })");
    expect(detail).toContain("Reagendar cita");
    expect(detail).not.toContain("Cancelar cita");
    expect(detail).toContain("Eliminar cita");
  });

  it("valida contacto y responsable dentro de la organización al guardar", () => {
    const route = read("src", "app", "api", "bookings", "[id]", "route.ts");
    const service = read("src", "server", "agenda", "service.ts");
    expect(route).toContain("contactId: z.string().min(1).nullable().optional()");
    expect(route).toContain("userId: z.string().min(1).nullable().optional()");
    expect(service).toContain('await requireContactName(input.organizationId, contactId)');
    expect(service).toContain("schema.member.organizationId");
    expect(service).toContain("values.contactId !== booking.contactId");
  });

  it("carga contactos al abrir el selector y mantiene la búsqueda por nombre o teléfono", () => {
    const picker = read("src", "components", "contact-picker.tsx");
    expect(picker).toContain('by: "name"');
    expect(picker).toContain("onChange={(event) => { onText(event.target.value); setOpen(true); }}");
    expect(picker).toContain("Buscando…");
  });

  it("expone eliminación autenticada y aislada por organización", () => {
    const route = read("src", "app", "api", "bookings", "[id]", "route.ts");
    const service = read("src", "server", "agenda", "service.ts");
    expect(route).toContain("export const DELETE = withOwnRecord(\"booking\"");
    expect(route).toContain("deleteBooking({ organizationId: session.organizationId");
    expect(service).toContain("export async function deleteBooking");
    expect(service).toContain("schema.booking.organizationId");
    expect(service).toContain("eq(schema.booking.id, booking.id)");
  });
});
