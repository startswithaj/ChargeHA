import { z } from "zod";
import { publicProcedure, router } from "../../../../server/src/trpc/trpc.ts";
import { SUNGROW_SECRET_KEYS, sungrowConfigDef } from "./config.ts";
import { createPluginConfigProcedures } from "../../../createPluginConfigProcedures.ts";
import type { PluginDependencies } from "@chargeha/server/bootstrap/PluginDependencies";
import type { SungrowPlugin } from "./SungrowPlugin.ts";
import { sungrowRegionSchema } from "../shared/regions.ts";

const credentialsInput = z.object({
  region: sungrowRegionSchema,
  email: z.string(),
  password: z.string(),
});

const testConnectionInput = credentialsInput.extend({ psId: z.string() });

export function createSungrowRouter(
  deps: PluginDependencies,
  plugin: Pick<SungrowPlugin, "listPlants" | "testConnection">,
) {
  return router({
    ...createPluginConfigProcedures(
      deps,
      sungrowConfigDef,
      SUNGROW_SECRET_KEYS,
    ),

    listPlants: publicProcedure
      .input(credentialsInput)
      .mutation(({ input }) => plugin.listPlants(input)),

    testConnection: publicProcedure
      .input(testConnectionInput)
      .mutation(({ input }) => plugin.testConnection(input)),
  });
}
