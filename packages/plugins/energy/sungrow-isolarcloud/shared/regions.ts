import { z } from "zod";

// Each iSolarCloud region has its own gateway. Only Australia has been tested;
// add the others here as users on them confirm the plugin works:
// - China https://gateway.isolarcloud.com (expects plant detail without func_code "5"),
// - international https://gateway.isolarcloud.com.hk
// - Europe https://gateway.isolarcloud.eu
// - India https://gateway.isolarcloud.in
export const SUNGROW_REGIONS = {
  australia: "https://augateway.isolarcloud.com",
} as const;

export type SungrowRegion = keyof typeof SUNGROW_REGIONS;

export const DEFAULT_REGION: SungrowRegion = "australia";

export const sungrowRegionSchema = z.enum(
  Object.keys(SUNGROW_REGIONS) as [SungrowRegion, ...SungrowRegion[]],
);

/** A saved or typed region, falling back to the default when it isn't known. */
export const parseRegion = (raw: unknown): SungrowRegion =>
  sungrowRegionSchema.catch(DEFAULT_REGION).parse(raw);
