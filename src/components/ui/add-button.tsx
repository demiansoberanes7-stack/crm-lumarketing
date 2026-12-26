import { Plus } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

/**
 * Botón con el que se agrega algo en un módulo. Siempre dice qué: «Agregar
 * cita», «Agregar proveedor»; «Crear» queda para lo que se elabora (cotización,
 * volante, hoja, flujo). El formulario que abre lleva el mismo título y termina
 * en «Guardar…». En el teléfono va primero y a todo lo ancho (`data-add`).
 */
export function AddButton({ children, size = "sm", ...props }: ButtonProps) {
  return (
    <Button size={size} data-add {...props}>
      <Plus className="h-4 w-4" aria-hidden />
      {children}
    </Button>
  );
}
