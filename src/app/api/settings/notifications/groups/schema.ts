import { z } from "zod";

export const groupSchema = z.object({
  name: z.string().trim().min(2, "Escribe un nombre").max(80),
  userIds: z.array(z.string().max(255)).max(200),
});
