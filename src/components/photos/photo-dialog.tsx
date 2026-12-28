import type { ReactNode } from "react";
import { X } from "lucide-react";

/** Pantalla completa para trabajar una foto: la imagen arriba y los controles a la mano. */
export function PhotoDialog({ name, title, hint, busy, onClose, image, children, ...rest }: {
  name: string; title: string; hint: string; busy?: boolean; onClose: () => void; image: ReactNode; children: ReactNode; "data-photo-editor"?: string; "data-photo-adjust"?: string;
}) {
  return (
    <div role="dialog" aria-modal="true" aria-label={`${title}: ${name}`} className="fixed inset-0 z-50 flex flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]" {...rest}>
      <header className="flex items-center justify-between gap-3 border-b px-4 py-2">
        <div className="min-w-0"><h2 className="font-semibold">{title}</h2><p role="status" className="text-sm text-text-2">{hint}</p></div>
        <button type="button" aria-label="Cerrar" disabled={busy} onClick={onClose} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-accent"><X className="h-5 w-5" aria-hidden /></button>
      </header>
      <div className="relative flex min-h-0 flex-1 items-center justify-center bg-subtle p-2">{image}</div>
      <footer className="border-t px-4 py-3"><div className="mx-auto max-w-3xl space-y-2">{children}</div></footer>
    </div>
  );
}
