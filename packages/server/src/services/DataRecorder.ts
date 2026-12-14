import type { EnergyData } from "@chargeha/shared";
import { systemConfigDef } from "@chargeha/shared/configSections";
import type { AppDatabase } from "../db/AppDatabase.ts";
import type { ConfigService } from "./ConfigService.ts";
import type { VehicleManager } from "./VehicleManager.ts";
import type { ChargingPointManager } from "./ChargingPointManager.ts";
import type { TariffService } from "./TariffService.ts";
import type { TypedEventEmitter } from "./TypedEventEmitter.ts";
import type { Logger } from "../lib/Logger.ts";
import { isHome as computeIsHome, parseHomeCoords } from "@chargeha/shared/geo";
import { calculateSolarAttribution } from "@chargeha/shared/solarAttribution";

const DEFAULT_INTERVAL_SECONDS =
  systemConfigDef.recordingIntervalSeconds.default;
const DEFAULT_DATA_RETENTION_DAYS = 730;
const DEFAULT_LOG_RETENTION_DAYS = 30;
const PRUNE_EVERY_N_TICKS = 100;

const isValidInterval = (seconds: number): boolean =>
  Number.isInteger(seconds) && seconds > 0;

export class DataRecorder {
  private readonly db: AppDatabase;
  private readonly configService: ConfigService;
  private readonly vehicleManager: VehicleManager;
  private readonly chargingPointManager: ChargingPointManager;
  private readonly tariffService: TariffService;
  private readonly logger: Logger;
  // Promise of the next pending setTimeout id. The async ctor-time scheduling means the id isn't known synchronously — wrapping it in a promise
  // lets `stop()` always await the in-flight schedule and clear whatever id it lands on.
  private timer: Promise<ReturnType<typeof setTimeout>> | null = null;
  private latestRealtime: EnergyData | null = null;
  private tickCount = 0;

  constructor(
    db: AppDatabase,
    configService: ConfigService,
    vehicleManager: VehicleManager,
    chargingPointManager: ChargingPointManager,
    tariffService: TariffService,
    eventEmitter: TypedEventEmitter,
    logger: Logger,
  ) {
    this.db = db;
    this.configService = configService;
    this.vehicleManager = vehicleManager;
    this.chargingPointManager = chargingPointManager;
    this.tariffService = tariffService;
    this.logger = logger;

    eventEmitter.subscribe("energy_update", (data) => {
      this.latestRealtime = data;
    });
    this.start();
  }

  private start(): void {
    this.logger.info("Started");
    this.scheduleNext();
  }

  async stop(): Promise<void> {
    if (!this.timer) return;
    const id = await this.timer;
    clearTimeout(id);
    this.timer = null;
  }

  private scheduleNext(): void {
    // Read interval from DB config each tick (same pattern as ChargeController)
    this.timer = (async () => {
      const seconds = await this.readIntervalSeconds();
      return setTimeout(() => this.tick(seconds), seconds * 1000);
    })();
  }

  private async readIntervalSeconds(): Promise<number> {
    try {
      const { recordingIntervalSeconds } = await this.configService.getSystem();
      return isValidInterval(recordingIntervalSeconds)
        ? recordingIntervalSeconds
        : DEFAULT_INTERVAL_SECONDS;
    } catch (error) {
      this.logger.warn(
        "Failed to read recording_interval_seconds config:",
        error,
      );
      return DEFAULT_INTERVAL_SECONDS;
    }
  }

  private async tick(intervalSeconds: number): Promise<void> {
    await this.record(intervalSeconds);

    // Periodic pruning of old data
    this.tickCount++;
    if (this.tickCount % PRUNE_EVERY_N_TICKS === 0) {
      try {
        const dataVal = await this.db.getConfig("data_retention_days");
        const dataDays =
          parseInt(dataVal ?? String(DEFAULT_DATA_RETENTION_DAYS), 10) ||
          DEFAULT_DATA_RETENTION_DAYS;
        const logVal = await this.db.getConfig("log_retention_days");
        const logDays =
          parseInt(logVal ?? String(DEFAULT_LOG_RETENTION_DAYS), 10) ||
          DEFAULT_LOG_RETENTION_DAYS;
        await this.db.pruneEnergyReadings(dataDays);
        await this.db.pruneVehicleChargeReadings(dataDays);
        await this.db.pruneVehiclePollLogs(dataDays);
        // Plugin logs are noisy per-API-call entries — short retention.
        await this.db.prunePluginLogs(logDays);
      } catch (error) {
        this.logger.error("Failed to prune old data:", error);
      }
    }

    this.scheduleNext();
  }

  private async record(intervalSeconds: number): Promise<void> {
    if (!this.latestRealtime) return;

    // Resolve tariff rate once per recording tick for both energy and vehicle readings
    const ratePerKwh = await this.tariffService.resolveCurrentRate();

    try {
      await this.db.insertEnergyReading({
        realtime: this.latestRealtime,
        ratePerKwh,
        intervalSeconds,
      });
    } catch (error) {
      this.logger.error("Failed to write energy reading:", error);
    }

    try {
      await this.recordChargeReadings(ratePerKwh, intervalSeconds);
    } catch (error) {
      this.logger.error(
        "Failed to write charge reading:",
        error,
      );
    }
  }

  // Measured values only; a meterless charging session records zero power.
  private async recordChargeReadings(
    ratePerKwh: number | null,
    intervalSeconds: number,
  ): Promise<void> {
    if (!this.latestRealtime) return;

    const points = await this.chargingPointManager.getChargersWithState();
    // A passive smart charger and the car's own point are one physical
    // session: key both to the vehicle (same rule as getChargingLoadW) and
    // record once, preferring the point that resolves the vehicle.
    const active = points
      .filter((p) => p.active && p.state?.isCharging === true)
      .sort((a, b) =>
        Number(a.resolvedVehicleId === null) -
        Number(b.resolvedVehicleId === null)
      );
    const deduped = [
      ...active.reduce(
        (acc, p) =>
          acc.has(p.passiveForVehicleId ?? p.resolvedVehicleId ?? p.id)
            ? acc
            : acc.set(p.passiveForVehicleId ?? p.resolvedVehicleId ?? p.id, p),
        new Map<string, (typeof points)[number]>(),
      ).values(),
    ];
    const charging = await Promise.all(
      deduped.map(async (p) => {
        const vehicleId = p.passiveForVehicleId ?? p.resolvedVehicleId;
        return {
          id: vehicleId ?? p.id,
          chargePowerKw: p.state?.chargePowerKw ?? 0,
          chargeAmps: p.state?.chargeAmps ?? 0,
          vehicle: vehicleId !== null
            ? await this.vehicleManager.getState(vehicleId)
            : null,
        };
      }),
    );
    const totalChargePowerW = charging
      .reduce((sum, p) => sum + p.chargePowerKw * 1000, 0);

    if (charging.length === 0) return;

    const energy = this.latestRealtime;
    const solarProductionW = energy.solarProductionW;
    const homeConsumptionW = energy.homeConsumptionW;
    // When the energy poll failed, the home/solar values are zeros (a breadcrumb
    // written by EnergyPoller) so we cannot compute solar attribution. Charge
    // everything to grid — that is the safe default during an inverter outage.
    const energyPollFailed = energy.pollFailed === true;

    const homeLat = await this.db.getConfig("home_latitude");
    const homeLng = await this.db.getConfig("home_longitude");
    const home = parseHomeCoords(homeLat, homeLng);

    await charging.reduce(
      (chain, { id, chargePowerKw, chargeAmps, vehicle }) => {
        const chargePowerW = chargePowerKw * 1000;
        const isHome = (vehicle ? computeIsHome(home, vehicle) : null) ?? true; // Default to home if unknown

        // For away charging: solar_contribution_w = 0, grid_contribution_w = 0
        const homeAttribution = this.attributeHomeCharge(
          energyPollFailed,
          chargePowerW,
          totalChargePowerW,
          solarProductionW,
          homeConsumptionW,
        );
        const awayDefault = { solarContributionW: 0, gridContributionW: 0 };
        const { solarContributionW, gridContributionW } = isHome
          ? homeAttribution
          : awayDefault;
        // charge_power_w carries the total for away aggregation

        return chain.then(() =>
          this.db.insertVehicleChargeReading({
            vehicleId: id,
            chargePowerW,
            chargeAmps,
            batteryLevel: vehicle?.batteryLevel ?? null,
            solarContributionW,
            gridContributionW,
            isHome,
            ratePerKwh,
            intervalSeconds,
          })
        );
      },
      Promise.resolve(),
    );
  }

  // Resolve the per-vehicle attribution at home, routing all charging to grid
  // when the latest energy poll failed (we cannot trust solar/home values).
  private attributeHomeCharge(
    energyPollFailed: boolean,
    chargePowerW: number,
    totalChargePowerW: number,
    solarProductionW: number,
    homeConsumptionW: number,
  ): { solarContributionW: number; gridContributionW: number } {
    if (energyPollFailed) {
      return { solarContributionW: 0, gridContributionW: chargePowerW };
    }
    const { solarW, gridW } = calculateSolarAttribution(
      chargePowerW,
      totalChargePowerW,
      solarProductionW,
      homeConsumptionW,
    );
    return { solarContributionW: solarW, gridContributionW: gridW };
  }
}
