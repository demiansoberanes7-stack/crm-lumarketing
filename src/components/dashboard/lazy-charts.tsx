"use client";

import { lazy, Suspense, type ComponentProps, type ComponentType } from "react";
import type * as Charts from "./charts";

/**
 * Las gráficas del Dashboard, pedidas aparte: la librería que las dibuja pesa más
 * que el resto de la pantalla. Los números salen primero y cada gráfica ocupa su
 * lugar desde el inicio, así nada se recorre cuando llega.
 */
function later<Name extends "AreaChartCard" | "GaugeChart" | "GroupedBars" | "HorizontalBarChart" | "MountainChart" | "PieChartCard">(name: Name, height: (props: ComponentProps<(typeof Charts)[Name]>) => number) {
  type Props = ComponentProps<(typeof Charts)[Name]>;
  const Chart = lazy(async () => ({ default: (await import("./charts"))[name] as unknown as ComponentType<object> }));
  return function LaterChart(props: Props) {
    return <Suspense fallback={<div aria-hidden className="animate-pulse rounded-lg bg-subtle" style={{ height: height(props) }} />}><Chart {...props} /></Suspense>;
  };
}
export const AreaChartCard = later("AreaChartCard", (props) => (props.height ?? 250) + 40);
export const MountainChart = later("MountainChart", (props) => (props.height ?? 264) + 40);
export const PieChartCard = later("PieChartCard", (props) => props.height ?? 250);
export const GaugeChart = later("GaugeChart", (props) => props.height ?? 200);
export const HorizontalBarChart = later("HorizontalBarChart", (props) => props.height ?? 200);
export const GroupedBars = later("GroupedBars", (props) => props.data.length * 72 + 40);
