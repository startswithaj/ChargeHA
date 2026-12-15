import type { AnyRouter } from "@trpc/server";
import type { EnergySourceAdapter } from "@chargeha/shared";
import type { PluginDependencies } from "@chargeha/server/bootstrap/PluginDependencies";
import type { EnergyPlugin, PluginHealthCheck } from "@chargeha/shared/plugins";
import { SUNGROW_SECRET_KEYS, sungrowConfigDef } from "./config.ts";
import { SungrowAdapter } from "./SungrowAdapter.ts";
import {
  SungrowAuthError,
  SungrowClient,
  type SungrowPlantSummary,
} from "./SungrowClient.ts";
import { createSungrowRouter } from "./router.ts";
import { parseRegion, type SungrowRegion } from "../shared/regions.ts";

type SungrowUiResult<T> =
  | ({ success: true } & T)
  | { success: false; error: string };

interface SungrowCredentials {
  region: SungrowRegion;
  email: string;
  password: string;
}

export class SungrowPlugin implements EnergyPlugin {
  readonly id = "sungrow_isolarcloud";
  readonly displayName = "Sungrow (Cloud / iSolarCloud)";
  readonly vendor = "Sungrow";
  readonly settingsComponentKey = "sungrow-isolarcloud-config";
  readonly configDef = sungrowConfigDef;
  readonly secretKeys = SUNGROW_SECRET_KEYS;

  private wizardClient: { key: string; client: SungrowClient } | null = null;

  constructor(private readonly deps: PluginDependencies) {
    deps.log.info("Sungrow iSolarCloud plugin initialized");
  }

  private wizardClientFor(
    { region, email, password }: SungrowCredentials,
  ): SungrowClient {
    const key = `${region}\n${email}\n${password}`;
    if (this.wizardClient?.key !== key) {
      this.wizardClient = {
        key,
        client: new SungrowClient(region, email, password, this.deps.log),
      };
    }
    return this.wizardClient.client;
  }

  // A setup click is a deliberate retry, e.g. after unlocking the account, so
  // it must not inherit an earlier refusal from the cached client.
  private forgetRefusedLogin(err: unknown): void {
    if (err instanceof SungrowAuthError) this.wizardClient = null;
  }

  async listPlants(
    credentials: SungrowCredentials,
  ): Promise<SungrowUiResult<{ plants: SungrowPlantSummary[] }>> {
    this.deps.log.info(
      `iSolarCloud (ui) listPlants requested (${credentials.region})`,
    );
    try {
      const plants = await this.wizardClientFor(credentials).getPlants();
      this.deps.log.info(
        `iSolarCloud (ui) listPlants → ${plants.length} plant(s)`,
      );
      return { success: true, plants };
    } catch (err) {
      this.deps.log.warn(`iSolarCloud (ui) listPlants failed: ${err}`);
      this.forgetRefusedLogin(err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Login failed",
      };
    }
  }

  async testConnection(
    { psId, ...credentials }: SungrowCredentials & { psId: string },
  ): Promise<SungrowUiResult<{ systemName: string }>> {
    this.deps.log.info(`iSolarCloud (ui) testConnection for plant ${psId}`);
    try {
      const client = this.wizardClientFor(credentials);
      const plants = await client.getPlants();
      const match = plants.find((p) => p.psId === psId);
      if (!match) {
        return { success: false, error: "Plant not found on this account" };
      }
      await client.getPlantDetail(psId);
      this.deps.log.info(`iSolarCloud (ui) testConnection ok — ${match.name}`);
      return { success: true, systemName: match.name };
    } catch (err) {
      this.deps.log.warn(`iSolarCloud (ui) testConnection failed: ${err}`);
      this.forgetRefusedLogin(err);
      return {
        success: false,
        error: err instanceof Error ? err.message : "Connection failed",
      };
    }
  }

  async createAdapter(): Promise<EnergySourceAdapter> {
    const region = parseRegion(await this.deps.getConfig("region"));
    const email = await this.deps.getConfig("email");
    const password = await this.deps.getSecret("password");
    const psId = await this.deps.getConfig("ps_id");
    if (!email || !password || !psId) {
      throw new Error("Sungrow iSolarCloud credentials incomplete");
    }
    return new SungrowAdapter(
      new SungrowClient(region, email, password, this.deps.log),
      psId,
    );
  }

  shutdown(): Promise<void> {
    this.wizardClient = null;
    return Promise.resolve();
  }

  getRouter(): AnyRouter {
    return createSungrowRouter(this.deps, this);
  }

  getHealthChecks(): PluginHealthCheck[] {
    return [];
  }
}
