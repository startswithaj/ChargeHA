import type {
  CumulativeEnergyData,
  EnergyData,
  VehicleChargeState,
} from "@chargeha/shared";
import { AppDatabase } from "../db/AppDatabase.ts";
import type { VehicleManager } from "../services/VehicleManager.ts";
import type { ChargingPointManager } from "../services/ChargingPointManager.ts";
import { DataRecorder } from "../services/DataRecorder.ts";
import { ConfigService } from "../services/ConfigService.ts";
import type { EnergyAdapterManager } from "../services/EnergyAdapterManager.ts";
import { throwingMock } from "./throwingMock.ts";
import { TariffService } from "../services/TariffService.ts";
import { TypedEventEmitter } from "../services/TypedEventEmitter.ts";
import type { Logger } from "../lib/Logger.ts";
import { MockRecorderVehicleManager } from "./MockRecorderVehicleManager.ts";

export const ENERGY_DATA: EnergyData = {
  solarProductionW: 5000,
  gridPowerW: -1000,
  homeConsumptionW: 4000,
  batteryPowerW: null,
  batterySoc: null,
  gridVoltageV: null,
  lastUpdated: "2024-01-01T00:00:00.000Z",
};

export const CHARGE_STATE: VehicleChargeState = {
  vehicleId: "VIN1",
  batteryLevel: 50,
  chargeLimit: 80,
  isCharging: true,
  isPluggedIn: true,
  isOnline: true,
  chargeAmps: 16,
  chargeAmpsMax: 32,
  chargeAmpsMin: 5,
  chargePowerKw: 3.7,
  chargerVoltage: 230,
  chargerPhases: 1,
  energyAddedKwh: 5,
  minutesToFull: 120,
  chargePortOpen: true,
  vehicleName: "Test Car",
  lastUpdated: "2024-01-01T00:00:00.000Z",
  latitude: -37.8136,
  longitude: 144.9631,
  isHome: true,
};

const CUMULATIVE_DEFAULTS: CumulativeEnergyData = {
  solarProducedWh: 0,
  gridImportedWh: 0,
  gridExportedWh: 0,
  dailySolarProducedWh: 0,
  dailyGridImportWh: 0,
  dailyGridExportWh: 0,
};

// Charging points mirroring the mock vehicles 1:1 (Tesla parity): linked
// point per vehicle, charger state carrying the same measured values.
export function mockChargingPoints(
  vehicles: MockRecorderVehicleManager,
): ChargingPointManager {
  return {
    getChargersWithState: () =>
      Promise.resolve(
        [...vehicles.getAllStates()].map(([id, state]) => ({
          id: `cp-${id}`,
          active: true,
          resolvedVehicleId: id,
          state: {
            isCharging: state.isCharging,
            chargePowerKw: state.chargePowerKw,
            chargeAmps: state.chargeAmps,
          },
        })),
      ),
  } as unknown as ChargingPointManager;
}

export function feedEnergy(
  emitter: TypedEventEmitter,
  data: EnergyData,
): void {
  emitter.emit("energy_update", { ...data, ...CUMULATIVE_DEFAULTS });
}

export interface DataRecorderHarness {
  db: AppDatabase;
  configService: ConfigService;
  vehicleManager: MockRecorderVehicleManager;
  tariffService: TariffService;
  emitter: TypedEventEmitter;
  recorder: DataRecorder;
}

export async function createDataRecorderHarness(
  logger: Logger,
): Promise<DataRecorderHarness> {
  const db = new AppDatabase(":memory:");
  await db.init();
  const vehicleManager = new MockRecorderVehicleManager();
  const tariffService = new TariffService(db, logger);
  const emitter = new TypedEventEmitter();
  const configService = new ConfigService(
    db,
    throwingMock<EnergyAdapterManager>("EnergyAdapterManager"),
    null,
    logger,
  );
  const recorder = new DataRecorder(
    db,
    configService,
    vehicleManager as unknown as VehicleManager,
    mockChargingPoints(vehicleManager),
    tariffService,
    emitter,
    logger,
  );
  // DataRecorder auto-starts in its ctor; stop the initial timer so each
  // test can drive scheduleNext / tick deterministically without a
  // stray ambient tick firing mid-test.
  await recorder.stop();
  return {
    db,
    configService,
    vehicleManager,
    tariffService,
    emitter,
    recorder,
  };
}
