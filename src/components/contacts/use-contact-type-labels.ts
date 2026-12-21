"use client";

import { useEffect, useState } from "react";
import { DEFAULT_CONTACT_TYPE_LABELS, normalizeContactTypeLabels } from "@/lib/contact-type-labels";

export function useContactTypeLabels() {
  const [labels, setLabels] = useState(DEFAULT_CONTACT_TYPE_LABELS);

  useEffect(() => {
    let active = true;
    fetch("/api/contact-type-labels", { cache: "no-store" })
      .then((response) => response.ok ? response.json() as Promise<{ labels?: unknown }> : null)
      .then((data) => {
        if (active && data?.labels && typeof data.labels === "object") {
          setLabels(normalizeContactTypeLabels(data.labels as Partial<typeof DEFAULT_CONTACT_TYPE_LABELS>));
        }
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  return labels;
}
