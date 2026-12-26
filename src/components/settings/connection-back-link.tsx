"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { isConnectionPage } from "@/config/nav";

/** Las pantallas de cada integración no están en el menú: este es su regreso. */
export function ConnectionBackLink() {
  const pathname = usePathname();
  if (!isConnectionPage(pathname)) return null;
  return (
    <Link
      href="/settings/connections"
      className="-ml-1 mb-3 inline-flex min-h-9 items-center gap-1.5 rounded-md px-1 text-[13px] font-medium text-text-2 hover:text-foreground"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden /> Conexiones
    </Link>
  );
}
