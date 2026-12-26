"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/**
 * Logo subido por el negocio, en el menú. En modo oscuro se vuelve blanco y
 * grises (clase `logo-mono` en globals.css), pero solo si hace falta: un logo de
 * letras negras no se leería; uno que ya es claro o que trae su propio fondo se
 * deja como está.
 */
export function BusinessLogo({ src, alt, className }: { src: string; alt: string; className?: string }) {
  const [mono, setMono] = useState(false);
  const ref = useRef<HTMLImageElement>(null);

  function inspect() {
    const image = ref.current;
    if (!image?.naturalWidth) return;
    try {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return;
      context.drawImage(image, 0, 0, 48, 48);
      setMono(isDarkCutout(context.getImageData(0, 0, 48, 48).data));
    } catch {
      // Imagen de otro sitio: el navegador no deja leerla. Se deja como está.
    }
  }
  // La imagen puede haber cargado antes de que React escuche `onLoad`.
  useEffect(() => { if (ref.current?.complete) inspect(); }, [src]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img ref={ref} src={src} alt={alt} onLoad={inspect} className={cn(mono && "logo-mono", className)} />
  );
}

/** ¿Dibujo oscuro sobre fondo transparente? `data` son píxeles RGBA. */
export function isDarkCutout(data: Uint8ClampedArray): boolean {
  let clear = 0, solid = 0, dark = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3]! < 40) { clear += 1; continue; }
    solid += 1;
    if (0.299 * data[i]! + 0.587 * data[i + 1]! + 0.114 * data[i + 2]! < 90) dark += 1;
  }
  return solid > 0 && clear / (clear + solid) > 0.15 && dark / solid > 0.2;
}
