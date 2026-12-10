"use client";

import { useCallback, useEffect, useState } from "react";

export type ProjectTaskProjectCount = {
  projectId: string;
  projectName: string;
  total: number;
  pending: number;
  completed: number;
};

export type ProjectTaskCounts = {
  total: number;
  pending: number;
  completed: number;
  projectsWithPending: number;
  projects: ProjectTaskProjectCount[];
};

/** Lee una vez los agregados del lateral y los refresca al volver a la pestaña. */
export function useProjectTaskCounts(): ProjectTaskCounts | null {
  const [counts, setCounts] = useState<ProjectTaskCounts | null>(null);
  const refetch = useCallback(async () => {
    const response = await fetch("/api/projects/task-counts").catch(() => null);
    if (!response?.ok) {
      setCounts(null);
      return;
    }
    const data = (await response.json().catch(() => null)) as Partial<ProjectTaskCounts> | null;
    if (
      typeof data?.total !== "number" ||
      typeof data.pending !== "number" ||
      typeof data.completed !== "number" ||
      typeof data.projectsWithPending !== "number"
    ) {
      setCounts(null);
      return;
    }
    const projects = Array.isArray(data?.projects)
      ? data.projects.flatMap((item): ProjectTaskProjectCount[] => {
        if (
          typeof item?.projectId !== "string" ||
          typeof item.projectName !== "string" ||
          typeof item.total !== "number" ||
          typeof item.pending !== "number"
        ) return [];
        return [{
          projectId: item.projectId,
          projectName: item.projectName,
          total: item.total,
          pending: item.pending,
          completed: typeof item.completed === "number" ? item.completed : item.total - item.pending,
        }];
      })
      : [];
    setCounts({
      total: data.total,
      pending: data.pending,
      completed: data.completed,
      projectsWithPending: data.projectsWithPending,
      projects,
    });
  }, []);

  useEffect(() => {
    void refetch();
    window.addEventListener("focus", refetch);
    return () => window.removeEventListener("focus", refetch);
  }, [refetch]);

  return counts;
}
