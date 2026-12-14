import type { EnergyData } from "@chargeha/shared";
import type { EnergyReadingInput } from "../db/types.ts";

export const TEST_INTERVAL_SECONDS = 60;

export function energyReadingInput(
  realtime: EnergyData,
  overrides: Partial<Omit<EnergyReadingInput, "realtime">> = {},
): EnergyReadingInput {
  return {
    realtime,
    ratePerKwh: null,
    intervalSeconds: TEST_INTERVAL_SECONDS,
    ...overrides,
  };
}
