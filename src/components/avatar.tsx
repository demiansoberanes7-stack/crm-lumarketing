import { avatarColor, cn, initials } from "@/lib/utils";
import { inferGenderFromName } from "@/lib/name-gender";

function GenderIcon({
  gender,
  className,
}: {
  gender: "female" | "male" | "unknown";
  className?: string;
}) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className,
    "aria-hidden": true,
  };
  if (gender === "female") {
    return (
      <svg {...common}>
        <circle cx="12" cy="9" r="5.5" />
        <path d="M12 14.5V21M9 18h6" />
      </svg>
    );
  }
  if (gender === "male") {
    return (
      <svg {...common}>
        <circle cx="10.5" cy="13.5" r="5.5" />
        <path d="M14.5 9.5 20 4M15.5 4H20v4.5" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <circle cx="12" cy="8" r="3.5" />
      <path d="M5.5 20a6.5 6.5 0 0 1 13 0" />
    </svg>
  );
}

/** Avatar de contacto: iniciales sobre color estable (FR-006). */
export function ContactAvatar({
  name,
  seed,
  size = "md",
  className,
  gendered = false,
}: {
  name: string;
  /** Semilla del color (id o teléfono): estable para el mismo contacto. */
  seed: string;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Muestra un icono de género inferido en lugar de las iniciales. */
  gendered?: boolean;
}) {
  const sizes = {
    sm: "h-7 w-7 text-[10px]",
    md: "h-9 w-9 text-xs",
    lg: "h-12 w-12 text-sm",
  } as const;
  const gender = gendered ? inferGenderFromName(name) : "unknown";
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full font-semibold text-white",
        sizes[size],
        avatarColor(seed),
        className
      )}
      aria-hidden
    >
      {gendered ? <GenderIcon gender={gender} className="h-[58%] w-[58%]" /> : initials(name)}
    </div>
  );
}
