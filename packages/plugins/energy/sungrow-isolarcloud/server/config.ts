import { z } from "zod";
import {
  defineSection,
  type SectionKeys,
} from "@chargeha/shared/configSections";
import { DEFAULT_REGION, sungrowRegionSchema } from "../shared/regions.ts";

export const sungrowConfigDef = defineSection({
  sungrowRegion: {
    key: "region",
    schema: sungrowRegionSchema,
    default: DEFAULT_REGION,
  },
  sungrowEmail: { key: "email", schema: z.string(), default: "" },
  sungrowPassword: { key: "password", schema: z.string(), default: "" },
  sungrowPsId: { key: "ps_id", schema: z.string(), default: "" },
});

type SungrowConfigKey = SectionKeys<typeof sungrowConfigDef>;

export const SUNGROW_SECRET_KEYS: readonly SungrowConfigKey[] = [
  "password",
] as const satisfies readonly SungrowConfigKey[];
