import {
  type BetterSQLite3Database,
  drizzle,
} from "drizzle-orm/better-sqlite3";
import type { DatabaseDriver } from "@chargeha/shared/database-driver";
import { CompatDatabase } from "./SqliteCompat.ts";
import type {
  ChargerConfigMap,
  ChargerConfigPatch,
  ChargerSecretsMap,
  ChargingPointMode,
  EnergyData,
  VehicleMode,
} from "@chargeha/shared";
import { chargerConfigMapSchema } from "@chargeha/shared/schemas";
import type { CoreConfigKey } from "@chargeha/shared/configSections";
import { Logger } from "../lib/Logger.ts";
import {
  decrypt,
  maybeEncrypt,
  readSecret,
  storeSecret,
} from "../lib/Encryption.ts";
import type { TypedEventEmitter } from "../services/TypedEventEmitter.ts";
import { runMigrations } from "./MigrationRunner.ts";
import { ChargerRepository } from "./repositories/ChargerRepository.ts";
import { ConfigRepository } from "./repositories/ConfigRepository.ts";
import { EnergyRepository } from "./repositories/EnergyRepository.ts";
import { LogRepository } from "./repositories/LogRepository.ts";
import { ScheduleRepository } from "./repositories/ScheduleRepository.ts";
import { SessionRepository } from "./repositories/SessionRepository.ts";
import { TariffRepository } from "./repositories/TariffRepository.ts";
import { StatsRepository } from "./repositories/StatsRepository.ts";
import { VehicleRepository } from "./repositories/VehicleRepository.ts";

import type {
  ChargerRow,
  ControllerLogInput,
  ControllerLogRow,
  CreateLocalUserInput,
  CreateScheduleInput,
  CreateSessionInput,
  CreateTariffPeriodInput,
  EnergySummary,
  LocalUserRow,
  OidcConfigRow,
  PluginLogInput,
  RecentStateChange,
  ScheduleRow,
  SessionRow,
  TariffPeriodRow,
  UpsertChargerInput,
  UpsertOidcConfigInput,
  UpsertVehicleInput,
  VehicleChargeReadingInput,
  VehiclePollLogInput,
  VehicleRow,
} from "./types.ts";

// Parse a stored config/secrets object. A row written by a previous version,
// or hand-edited, must not take the process down — treat unparseable content
// as "no keys" and let the caller's missing-config path handle it.
function parseChargerMap(json: string): Record<string, string> {
  try {
    const parsed = chargerConfigMapSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

// Apply a patch: `null` removes the key, a string sets it. Never stores "".
function applyPatch(
  current: Record<string, string>,
  patch: ChargerConfigPatch,
): Record<string, string> {
  return Object.entries(patch).reduce<Record<string, string>>(
    (acc, [key, value]) => {
      const { [key]: _removed, ...rest } = acc;
      return value === null ? rest : { ...rest, [key]: value };
    },
    current,
  );
}

export class AppDatabase {
  private sqlite: DatabaseDriver;
  private logger: Logger;
  private readonly encryptionKey: string | null;
  private readonly eventEmitter: TypedEventEmitter | null;
  db: BetterSQLite3Database;
  chargers: ChargerRepository;
  config: ConfigRepository;
  energy: EnergyRepository;
  logs: LogRepository;
  schedules: ScheduleRepository;
  sessions: SessionRepository;
  stats: StatsRepository;
  tariffs: TariffRepository;
  vehicles: VehicleRepository;

  // Low-level driver access for seed scripts and migrations. Not for
  // runtime use — services should go through the repositories.
  getDriver(): DatabaseDriver {
    return this.sqlite;
  }

  constructor(
    pathOrDb: string | DatabaseDriver,
    encryptionKey: string | null = null,
    eventEmitter: TypedEventEmitter | null = null,
    logger?: Logger,
  ) {
    this.sqlite = typeof pathOrDb === "string"
      ? new CompatDatabase(pathOrDb)
      : pathOrDb;
    this.encryptionKey = encryptionKey;
    this.eventEmitter = eventEmitter;
    // Tests construct AppDatabase without a logger — fall back to an
    // error-only logger so test output stays clean.
    this.logger = logger ?? new Logger("DB", "error");
    this.sqlite.exec("PRAGMA journal_mode = WAL");
    this.sqlite.exec("PRAGMA busy_timeout = 5000");
    this.db = drizzle(this.sqlite as unknown as Parameters<typeof drizzle>[0]);
    this.chargers = new ChargerRepository(this.db);
    this.config = new ConfigRepository(this.db);
    this.energy = new EnergyRepository(this.db);
    this.logs = new LogRepository(this.db);
    this.schedules = new ScheduleRepository(this.db);
    this.sessions = new SessionRepository(this.db);
    this.stats = new StatsRepository(this.db);
    this.tariffs = new TariffRepository(this.db);
    this.vehicles = new VehicleRepository(this.db);
  }

  async init(): Promise<void> {
    // Run Drizzle migrations directly via @db/sqlite (not through drizzle proxy)
    // so we get proper error handling per migration.
    runMigrations(this.sqlite, this.logger);
    // Seed default tariff config keys if not already set
    const defaultRate = await this.getConfig("default_rate_per_kwh");
    if (defaultRate === null) await this.setConfig("default_rate_per_kwh", "0");
    const currencySymbol = await this.getConfig("currency_symbol");
    if (currencySymbol === null) await this.setConfig("currency_symbol", "$");
    const currencyCode = await this.getConfig("currency_code");
    if (currencyCode === null) await this.setConfig("currency_code", "AUD");
  }

  // ---- Energy ----
  async insertEnergyReading(
    realtime: EnergyData,
    ratePerKwh: number | null,
    intervalSeconds: number,
  ): Promise<void> {
    return await this.energy.insertEnergyReading(
      realtime,
      ratePerKwh,
      intervalSeconds,
    );
  }
  async getRecentReadings(
    limit = 60,
  ): Promise<Array<EnergyData & { timestamp: string }>> {
    return await this.energy.getRecentReadings(limit);
  }
  async getTodayEnergySummary(timezone: string): Promise<EnergySummary> {
    return await this.energy.getTodayEnergySummary(timezone);
  }
  async pruneEnergyReadings(retentionDays: number): Promise<void> {
    return await this.energy.pruneEnergyReadings(retentionDays);
  }
  // ---- Config ----
  async getConfig(key: CoreConfigKey): Promise<string | null> {
    return await this.config.getConfig(key);
  }
  async setConfig(key: CoreConfigKey, value: string | null): Promise<void> {
    await this.config.setConfig(key, value);
    this.eventEmitter?.emit("config_changed", { key });
  }
  // Raw, unprefixed access used by PluginDependencies. Plugins pass already-
  // namespaced keys like "tesla.client_id"; their own key unions are
  // enforced at the PluginDependencies boundary.
  async getPluginConfig(key: string): Promise<string | null> {
    return await this.config.getConfig(key);
  }
  async setPluginConfig(key: string, value: string | null): Promise<void> {
    await this.config.setConfig(key, value);
    this.eventEmitter?.emit("config_changed", { key });
  }
  // Atomic multi-key save: every key (plain and secret) is written before any
  // config_changed is emitted, so a subscriber rebuilding on the first event
  // can never read a half-applied save. The mid-save rebuild otherwise races
  // the writes, fails on an incomplete set, and — being the last rebuild —
  // leaves the adapter down until the next unrelated write.
  async setPluginConfigValues(
    plain: Record<string, string | null>,
    secrets: Record<string, string | null>,
  ): Promise<void> {
    await Promise.all(
      Object.entries(plain).map(([key, value]) =>
        this.config.setConfig(key, value)
      ),
    );
    await Promise.all(
      Object.entries(secrets).map(([key, value]) =>
        value === null
          ? this.config.setConfig(key, null)
          : storeSecret(this, key, value, this.encryptionKey)
      ),
    );
    [...Object.keys(plain), ...Object.keys(secrets)].forEach((key) =>
      this.eventEmitter?.emit("config_changed", { key })
    );
  }
  async setSecret(
    key: string,
    value: string,
    isEncrypted: boolean,
  ): Promise<void> {
    return await this.config.setSecret(key, value, isEncrypted);
  }
  async getSecret(
    key: string,
  ): Promise<{ value: string; isEncrypted: boolean } | null> {
    return await this.config.getSecret(key);
  }
  async hasEncryptedRows(): Promise<boolean> {
    return await this.config.hasEncryptedRows();
  }
  // Store a secret, encrypting it with the configured encryption key if one
  // is set. Wraps the low-level `setSecret` so callers don't need to know about encryption.
  async storeSecret(key: string, plaintext: string | null): Promise<void> {
    // null deletes the row
    if (plaintext === null) {
      await this.config.setConfig(key, null);
    } else {
      await storeSecret(this, key, plaintext, this.encryptionKey);
    }
    this.eventEmitter?.emit("config_changed", { key });
  }
  // Read a secret, decrypting it with the configured encryption key if the
  // stored row is marked encrypted. Wraps the low-level `getSecret`.
  async readSecret(key: string): Promise<string | null> {
    return await readSecret(this, key, this.encryptionKey);
  }
  // ---- Vehicles ----
  async getVehicle(id: string): Promise<VehicleRow | null> {
    return await this.vehicles.getVehicle(id);
  }
  async getVehicles(): Promise<VehicleRow[]> {
    return await this.vehicles.getVehicles();
  }
  async deleteVehicle(id: string): Promise<void> {
    // Schedules reference a vehicle but have no DB-level FK, so cascade here.
    await this.schedules.deleteSchedulesByVehicle(id);
    await this.vehicles.deleteVehicle(id);
  }
  async updateVehicleMode(id: string, mode: VehicleMode): Promise<void> {
    return await this.vehicles.updateVehicleMode(id, mode);
  }
  async updateVehiclePriority(id: string, priority: number): Promise<void> {
    return await this.vehicles.updateVehiclePriority(id, priority);
  }
  async getNextVehiclePriority(): Promise<number> {
    return await this.vehicles.getNextVehiclePriority();
  }
  async resequenceVehiclePriorities(): Promise<void> {
    return await this.vehicles.resequenceVehiclePriorities();
  }
  async upsertVehicle(input: UpsertVehicleInput): Promise<void> {
    return await this.vehicles.upsertVehicle(input);
  }
  async insertVehicleChargeReading(
    reading: VehicleChargeReadingInput,
  ): Promise<void> {
    return await this.vehicles.insertVehicleChargeReading(reading);
  }
  async pruneVehicleChargeReadings(retentionDays: number): Promise<void> {
    return await this.vehicles.pruneVehicleChargeReadings(retentionDays);
  }
  // ---- Chargers ----
  async getChargers(): Promise<ChargerRow[]> {
    return await this.chargers.getChargers();
  }
  async getCharger(id: string): Promise<ChargerRow | null> {
    return await this.chargers.getCharger(id);
  }
  async upsertCharger(input: UpsertChargerInput): Promise<void> {
    await this.chargers.upsertCharger(input);
  }
  async updateChargerMode(id: string, mode: ChargingPointMode): Promise<void> {
    await this.chargers.updateChargerMode(id, mode);
  }
  async updateChargerPriority(id: string, priority: number): Promise<void> {
    await this.chargers.updateChargerPriority(id, priority);
  }
  async updateChargerActive(id: string, active: boolean): Promise<void> {
    await this.chargers.updateChargerActive(id, active);
  }
  async updateChargerVehicleId(
    id: string,
    vehicleId: string | null,
  ): Promise<void> {
    await this.chargers.updateChargerVehicleId(id, vehicleId);
  }
  async deleteCharger(id: string): Promise<void> {
    // Schedules reference a charger but have no DB-level FK, so cascade here.
    await this.schedules.deleteSchedulesByCharger(id);
    await this.chargers.deleteCharger(id);
  }
  async resequenceChargerPriorities(): Promise<void> {
    await this.chargers.resequencePriorities();
  }

  // ---- Charger row-scoped config ----

  // Non-secret config for one charger row. Returns `{}` for a row with
  // nothing stored; throws when the row does not exist, because a caller asking for a missing charger's config has a bug it should hear about.
  async getChargerConfig(id: string): Promise<ChargerConfigMap> {
    const json = await this.chargers.getChargerConfigJson(id);
    if (json === null) throw new Error(`Charger not found: ${id}`);
    return parseChargerMap(json);
  }

  // Replace a row's non-secret config wholesale.
  async setChargerConfig(id: string, config: ChargerConfigMap): Promise<void> {
    await this.chargers.setChargerConfigJson(id, JSON.stringify(config));
  }

  // Set/remove individual non-secret keys, leaving the rest intact.
  async patchChargerConfig(
    id: string,
    patch: ChargerConfigPatch,
  ): Promise<void> {
    const current = await this.getChargerConfig(id);
    await this.setChargerConfig(id, applyPatch({ ...current }, patch));
  }

  // ---- Charger row-scoped secrets ----

  // Secrets for one charger row, decrypted. Throws when the stored value is
  // marked encrypted but ENCRYPTION_KEY is not set — the same contract as `Encryption.readSecret`. Returning the ciphertext would hand a plugin a "password" that silently fails against the device.
  async getChargerSecrets(id: string): Promise<ChargerSecretsMap> {
    const record = await this.chargers.getChargerSecretsRecord(id);
    if (record === null) throw new Error(`Charger not found: ${id}`);
    if (!record.isEncrypted) return parseChargerMap(record.value);
    if (!this.encryptionKey) {
      throw new Error(
        `Cannot decrypt secrets for charger ${id}: ENCRYPTION_KEY is not set`,
      );
    }
    return parseChargerMap(await decrypt(record.value, this.encryptionKey));
  }

  // Replace a row's secrets wholesale. Encrypts when a key is configured,
  // stores plaintext with the flag at 0 when it is not — the same degradation as `Encryption.storeSecret`, so the app still runs without ENCRYPTION_KEY.
  async setChargerSecrets(
    id: string,
    secrets: ChargerSecretsMap,
  ): Promise<void> {
    const json = JSON.stringify(secrets);
    const { value, isEncrypted } = await maybeEncrypt(json, this.encryptionKey);
    await this.chargers.setChargerSecretsRecord(id, value, isEncrypted);
  }

  async createChargerWithConfig(
    input: UpsertChargerInput,
    config: ChargerConfigMap,
    secrets: ChargerSecretsMap,
  ): Promise<void> {
    const { value, isEncrypted } = await maybeEncrypt(
      JSON.stringify(secrets),
      this.encryptionKey,
    );
    await this.chargers.insertCharger({
      ...input,
      chargerConfig: JSON.stringify(config),
      chargerSecrets: value,
      chargerSecretsEncrypted: isEncrypted,
    });
  }

  // Set/remove individual secret keys, leaving the rest intact.
  async patchChargerSecrets(
    id: string,
    patch: ChargerConfigPatch,
  ): Promise<void> {
    const current = await this.getChargerSecrets(id);
    await this.setChargerSecrets(id, applyPatch({ ...current }, patch));
  }

  // ---- Schedules ----
  async getSchedules(): Promise<ScheduleRow[]> {
    return await this.schedules.getSchedules();
  }
  async getSchedule(id: string): Promise<ScheduleRow | null> {
    return await this.schedules.getSchedule(id);
  }
  async createSchedule(input: CreateScheduleInput): Promise<void> {
    return await this.schedules.createSchedule(input);
  }
  async updateSchedule(
    id: string,
    input: Partial<Omit<CreateScheduleInput, "id">>,
  ): Promise<void> {
    return await this.schedules.updateSchedule(id, input);
  }
  async deleteSchedule(id: string): Promise<void> {
    return await this.schedules.deleteSchedule(id);
  }
  async deleteSchedulesByVehicle(vehicleId: string): Promise<void> {
    return await this.schedules.deleteSchedulesByVehicle(vehicleId);
  }
  // ---- Tariffs ----
  async getTariffPeriods(): Promise<TariffPeriodRow[]> {
    return await this.tariffs.getTariffPeriods();
  }
  async getTariffPeriod(id: number): Promise<TariffPeriodRow | null> {
    return await this.tariffs.getTariffPeriod(id);
  }
  async createTariffPeriod(input: CreateTariffPeriodInput): Promise<number> {
    return await this.tariffs.createTariffPeriod(input);
  }
  async updateTariffPeriod(
    id: number,
    input: Partial<CreateTariffPeriodInput>,
  ): Promise<void> {
    return await this.tariffs.updateTariffPeriod(id, input);
  }
  async deleteTariffPeriod(id: number): Promise<void> {
    return await this.tariffs.deleteTariffPeriod(id);
  }
  async deleteAllTariffPeriods(): Promise<void> {
    return await this.tariffs.deleteAllTariffPeriods();
  }
  // ---- Logs ----
  async insertControllerLogEntries(
    entries: ControllerLogInput[],
  ): Promise<void> {
    return await this.logs.insertControllerLogEntries(entries);
  }
  async getRecentStateChanges(
    sinceMinutes: number,
    after?: string,
  ): Promise<RecentStateChange[]> {
    return await this.logs.getRecentStateChanges(sinceMinutes, after);
  }
  async getLatestControllerLog(
    vehicleId: string,
    since: string,
  ): Promise<ControllerLogRow | null> {
    return await this.logs.getLatestControllerLog(vehicleId, since);
  }
  async pruneControllerLogs(retentionDays: number): Promise<void> {
    return await this.logs.pruneControllerLogs(retentionDays);
  }
  async insertVehiclePollLog(input: VehiclePollLogInput): Promise<void> {
    return await this.logs.insertVehiclePollLog(input);
  }
  async pruneVehiclePollLogs(retentionDays: number): Promise<void> {
    return await this.logs.pruneVehiclePollLogs(retentionDays);
  }
  async insertPluginLog(input: PluginLogInput): Promise<void> {
    return await this.logs.insertPluginLog(input);
  }
  async prunePluginLogs(retentionDays: number): Promise<void> {
    return await this.logs.prunePluginLogs(retentionDays);
  }
  // ---- Auth ----
  async createLocalUser(input: CreateLocalUserInput): Promise<LocalUserRow> {
    return await this.sessions.createLocalUser(input);
  }
  async getLocalUser(username: string): Promise<LocalUserRow | null> {
    return await this.sessions.getLocalUser(username);
  }
  async getFirstLocalUser(): Promise<LocalUserRow | null> {
    return await this.sessions.getFirstLocalUser();
  }
  async updateLocalUserPassword(
    username: string,
    passwordHash: string,
  ): Promise<void> {
    return await this.sessions.updateLocalUserPassword(username, passwordHash);
  }
  async deleteAllLocalUsers(): Promise<void> {
    return await this.sessions.deleteAllLocalUsers();
  }
  async upsertOidcConfig(
    input: UpsertOidcConfigInput,
  ): Promise<OidcConfigRow> {
    return await this.sessions.upsertOidcConfig(input);
  }
  async getOidcConfig(): Promise<OidcConfigRow | null> {
    return await this.sessions.getOidcConfig();
  }
  async deleteOidcConfig(): Promise<void> {
    return await this.sessions.deleteOidcConfig();
  }
  async deleteAllOidcConfigs(): Promise<void> {
    return await this.sessions.deleteAllOidcConfigs();
  }
  async createSession(input: CreateSessionInput): Promise<SessionRow> {
    return await this.sessions.createSession(input);
  }
  async getSession(id: string): Promise<SessionRow | null> {
    return await this.sessions.getSession(id);
  }
  async deleteSession(id: string): Promise<void> {
    return await this.sessions.deleteSession(id);
  }
  async deleteAllSessions(): Promise<void> {
    return await this.sessions.deleteAllSessions();
  }
  async deleteSessionsExcept(exceptId: string): Promise<void> {
    return await this.sessions.deleteSessionsExcept(exceptId);
  }
  async deleteExpiredSessions(): Promise<void> {
    return await this.sessions.deleteExpiredSessions();
  }

  close(): void {
    this.sqlite.close();
  }
}
