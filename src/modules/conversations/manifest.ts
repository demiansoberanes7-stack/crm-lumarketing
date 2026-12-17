import { defineModule } from "@/modules/shared";

export const conversationsModule = defineModule({
  id: "conversations",
  dependsOn: [],
  owns: ["conversation", "message", "media_asset", "inbound_webhook_event"],
});
