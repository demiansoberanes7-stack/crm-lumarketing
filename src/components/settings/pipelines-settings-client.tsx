"use client";

import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import type { PipelineDefinitionDto } from "@/components/pipeline/pipeline-client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { confirmAction } from "@/components/ui/confirm";
import { Loading } from "@/components/ui/loading";

export function PipelinesSettingsClient() {
  const [pipelines, setPipelines] = useState<PipelineDefinitionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const response = await fetch("/api/pipelines").catch(() => null);
    const data = response?.ok ? await response.json().catch(() => null) : null;
    if (!response?.ok || !Array.isArray(data?.pipelines)) {
      setError("No se pudieron cargar los pipelines.");
    } else {
      setPipelines(data.pipelines);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function archive(pipeline: PipelineDefinitionDto) {
    if (!(await confirmAction({ title: `¿Archivar el pipeline «${pipeline.name}»?`, description: "Se conservarán sus oportunidades e historial.", confirmLabel: "Archivar" }))) return;
    setDeleting(pipeline.key);
    setError(null);
    const response = await fetch(`/api/pipelines?pipeline=${encodeURIComponent(pipeline.key)}`, { method: "DELETE" }).catch(() => null);
    if (response?.ok) {
      setPipelines((current) => current.filter((item) => item.key !== pipeline.key));
    } else {
      const data = response ? await response.json().catch(() => null) : null;
      setError(data?.error?.message ?? "No se pudo archivar el pipeline.");
    }
    setDeleting(null);
  }

  const personal = pipelines.filter((pipeline) => !pipeline.isSystem);

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle>Pipelines personales</CardTitle>
        <CardDescription>
          Administra los pipelines personalizados de la organización. Archivar uno conserva sus oportunidades e historial.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading && <Loading kind="form" rows={4} label="Cargando pipelines…" />}
        {error && <p role="alert" className="text-sm text-danger-text">{error}</p>}
        {!loading && !error && personal.length === 0 && (
          <p className="text-sm text-muted-foreground">No hay pipelines personales.</p>
        )}
        {personal.map((pipeline) => (
          <div key={pipeline.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{pipeline.name}</p>
              <p className="text-xs text-muted-foreground">Clave: {pipeline.key}</p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="destructive"
              disabled={deleting !== null}
              onClick={() => void archive(pipeline)}
            >
              <Trash2 className="h-4 w-4" />
              {deleting === pipeline.key ? "Archivando…" : "Archivar"}
            </Button>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
