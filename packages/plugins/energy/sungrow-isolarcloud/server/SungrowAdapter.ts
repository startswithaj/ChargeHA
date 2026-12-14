import type {
  DeviceInfo,
  EnergyData,
  EnergySourceAdapter,
} from "@chargeha/shared";
import type { SungrowClient } from "./SungrowClient.ts";

const POLL_INTERVAL_SECONDS = 60;

/**
 * Read one numeric field. Values arrive as strings, usually wrapped as
 * `{ unit, value }`, and "no data" is the literal "--".
 */
function num(raw: unknown): number | null {
  const value = raw !== null && typeof raw === "object"
    ? (raw as Record<string, unknown>).value
    : raw;
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === "" || text === "--") return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

function firstNum(
  detail: Record<string, unknown>,
  ...keys: string[]
): number | null {
  return keys.reduce<number | null>(
    (found, key) => found ?? num(detail[key]),
    null,
  );
}

export function toEnergyData(detail: Record<string, unknown>): EnergyData {
  const solar = firstNum(detail, "pv_power_map_virgin", "curr_power") ?? 0;
  const grid = firstNum(detail, "power_grid_power_map_virgin") ?? 0;
  const home = firstNum(detail, "load_energy_map") ?? 0;
  return {
    solarProductionW: Math.round(solar),
    gridPowerW: Math.round(grid),
    homeConsumptionW: Math.round(home),
    batteryPowerW: firstNum(detail, "charging_discharging_power_map"),
    batterySoc: firstNum(detail, "battery_level_percent"),
    gridVoltageV: null,
    sourceUpdatedAt: null,
    lastUpdated: new Date().toISOString(),
  };
}

export class SungrowAdapter implements EnergySourceAdapter {
  constructor(
    private readonly client: SungrowClient,
    private readonly psId: string,
  ) {}

  connect(): Promise<void> {
    return Promise.resolve();
  }

  disconnect(): Promise<void> {
    return Promise.resolve();
  }

  async getRealtimeData(signal?: AbortSignal): Promise<EnergyData> {
    return toEnergyData(await this.client.getPlantDetail(this.psId, signal));
  }

  getDeviceInfo(): Promise<DeviceInfo> {
    return Promise.resolve({
      id: this.psId,
      name: `Sungrow plant ${this.psId}`,
      manufacturer: "Sungrow",
      model: "iSolarCloud",
    });
  }

  pollIntervalSeconds(): number {
    return POLL_INTERVAL_SECONDS;
  }
}
