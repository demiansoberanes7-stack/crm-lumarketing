import { cn } from "@/lib/utils";

/** Cada tipo de dato tiene su color; los tokens viven en `globals.css`. */
const TONES = {
  canal: "border-[color:var(--tag-canal-border)] bg-[var(--tag-canal-bg)] text-[color:var(--tag-canal-text)]",
  origen: "border-[color:var(--tag-origen-border)] bg-[var(--tag-origen-bg)] text-[color:var(--tag-origen-text)]",
  contenido: "border-[color:var(--tag-contenido-border)] bg-[var(--tag-contenido-bg)] text-[color:var(--tag-contenido-text)]",
  pipeline: "border-[color:var(--tag-pipeline-border)] bg-[var(--tag-pipeline-bg)] text-[color:var(--tag-pipeline-text)]",
  responsable: "border-[color:var(--tag-responsable-border)] bg-[var(--tag-responsable-bg)] text-[color:var(--tag-responsable-text)]",
} as const;

type TagKind = keyof typeof TONES;

/**
 * Etiquetas de la tarjeta de cliente: dos columnas iguales y el responsable en
 * su propia fila. Con un número impar de datos, el último ocupa las dos
 * columnas para que la cuadrícula no quede con un hueco.
 */
export function ContactTags({
  channel,
  origin,
  content,
  pipeline,
  estado,
  assignee,
}: {
  channel: string;
  origin: string | null;
  content: string | null;
  pipeline: string;
  estado: string;
  assignee: string | null;
}) {
  const tags: { kind: TagKind; name: string; text: string }[] = [
    { kind: "canal", name: "Canal", text: channel },
    ...(origin ? [{ kind: "origen" as const, name: "Origen", text: origin }] : []),
    ...(content ? [{ kind: "contenido" as const, name: "Contenido", text: content }] : []),
    { kind: "pipeline", name: "Pipeline", text: pipeline },
  ];
  return (
    <ul data-contact-tags data-estado={estado} className="mt-auto grid grid-cols-2 gap-1.5 border-t pt-3">
      {tags.map((tag, index) => (
        <Tag key={tag.kind} {...tag} wide={tags.length % 2 === 1 && index === tags.length - 1} />
      ))}
      <Tag kind="responsable" name="Responsable" text={assignee ? `Responsable: ${assignee}` : "Sin responsable"} wide />
    </ul>
  );
}

function Tag({ kind, name, text, wide }: { kind: TagKind; name: string; text: string; wide: boolean }) {
  return (
    <li
      data-tag={kind}
      title={`${name}: ${text.replace(/^Responsable: /, "")}`}
      className={cn(
        "flex h-7 min-w-0 items-center justify-center rounded-full border px-2.5 text-[11px] font-medium",
        TONES[kind],
        wide && "col-span-2"
      )}
    >
      <span className="truncate">{text}</span>
    </li>
  );
}
