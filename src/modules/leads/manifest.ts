import { defineModule } from "@/modules/shared";

export const leadsModule = defineModule({
  id: "leads",
  dependsOn: [],
  owns: ["lead", "pipeline_stage", "pipeline", "lead_stage_event"],
});
