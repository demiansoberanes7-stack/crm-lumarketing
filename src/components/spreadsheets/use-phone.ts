"use client";

import { useSyncExternalStore } from "react";

/** Teléfono de pie, o acostado (poca altura y dedo en vez de ratón). */
export const PHONE = "(max-width: 639px), (pointer: coarse) and (max-height: 500px)";

const subscribe = (notify: () => void) => {
  const media = window.matchMedia(PHONE);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
};

export const usePhone = () => useSyncExternalStore(subscribe, () => window.matchMedia(PHONE).matches, () => false);
