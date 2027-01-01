"use client";

import { createContext, useContext } from "react";

/** Microinteracciones encendidas (`FUNCIONES_NUEVAS=efectos`). Lo decide el servidor y lo reparte el cascarón. */
export const EffectsContext = createContext(false);
export const useEffectsOn = () => useContext(EffectsContext);

export const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
