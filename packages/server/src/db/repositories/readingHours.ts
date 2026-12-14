import { sql } from "drizzle-orm";
import { energyReadings, vehicleChargeReadings } from "../Schema.ts";

export const ENERGY_READING_HOURS =
  sql`(${energyReadings.intervalSeconds} / 3600.0)`;
export const CHARGE_READING_HOURS =
  sql`(${vehicleChargeReadings.intervalSeconds} / 3600.0)`;
