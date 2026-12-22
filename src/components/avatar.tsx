import { Mars, UserRound, Venus } from "lucide-react";
import { avatarColor, cn, initials } from "@/lib/utils";
import { inferGenderFromName } from "@/lib/name-gender";

/** Avatar de contacto: iniciales sobre color estable (FR-006). */
export function ContactAvatar({
  name,
  seed,
  size = "md",
  gendered = false,
}: {
  name: string;
  /** Semilla del color (id o teléfono): estable para el mismo contacto. */
  seed: string;
  size?: "sm" | "md" | "lg";
  /** Muestra un icono de género inferido en lugar de las iniciales. */
  gendered?: boolean;
}) {
  const sizes = {
    sm: "h-7 w-7 text-[10px]",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
  } as const;
  const gender = gendered ? inferGenderFromName(name) : "unknown";
  const GenderIcon = gender === "female" ? Venus : gender === "male" ? Mars : UserRound;
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
        sizes[size],
        avatarColor(seed)
      )}
      aria-hidden
    >
      {gendered ? <GenderIcon className="h-[55%] w-[55%]" strokeWidth={1.8} /> : initials(name)}
    </div>
  );
}
