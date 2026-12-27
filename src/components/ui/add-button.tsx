import { Children } from "react";
import { Plus } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";

/**
 * Botón con el que se agrega algo en un módulo. Siempre dice qué: «Agregar
 * cita», «Agregar proveedor»; «Crear» queda para lo que se elabora (cotización,
 * volante, hoja, flujo). El formulario que abre lleva el mismo título y termina
 * en «Guardar…». En el teléfono queda junto al título y se acorta a su verbo
 * (`data-add-rest`), salvo con `full`, donde cabe entero; el nombre completo lo sigue leyendo el lector de pantalla.
 */
export function AddButton({ children, size = "sm", full = false, ...props }: ButtonProps & { full?: boolean }) {
  const parts = Children.toArray(children);
  const text = parts.every((part) => typeof part === "string") ? parts.join("") : null;
  const cut = text?.indexOf(" ") ?? -1;
  return (
    <Button size={size} data-add aria-label={text ?? undefined} {...props}>
      <Plus className="h-4 w-4" aria-hidden />
      {text && cut > 0 ? <span>{text.slice(0, cut)}<span data-add-rest={full ? "full" : ""}>{text.slice(cut)}</span></span> : children}
    </Button>
  );
}
