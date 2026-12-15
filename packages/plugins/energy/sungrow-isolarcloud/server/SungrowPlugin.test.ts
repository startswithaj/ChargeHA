import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { stub } from "@std/testing/mock";
import { SungrowPlugin } from "./SungrowPlugin.ts";
import { SungrowAuthError, SungrowClient } from "./SungrowClient.ts";
import type { PluginDependencies } from "@chargeha/server/bootstrap/PluginDependencies";

describe("SungrowPlugin", () => {
  function makeDeps(config: Record<string, string>): PluginDependencies {
    return {
      log: { info() {}, warn() {}, error() {}, debug() {} },
      dbLog: { info() {}, warn() {}, error() {} },
      getConfig: (key: string) => Promise.resolve(config[key] ?? ""),
      getSecret: (key: string) => Promise.resolve(config[key] ?? ""),
    } as unknown as PluginDependencies;
  }

  it("identifies itself with the agreed ids", () => {
    const plugin = new SungrowPlugin(makeDeps({}));
    expect(plugin.id).toBe("sungrow_isolarcloud");
    expect(plugin.vendor).toBe("Sungrow");
    expect(plugin.settingsComponentKey).toBe("sungrow-isolarcloud-config");
  });

  it("marks password as the only secret", () => {
    expect([...new SungrowPlugin(makeDeps({})).secretKeys]).toEqual([
      "password",
    ]);
  });

  it("refuses to build an adapter when config is incomplete", async () => {
    const plugin = new SungrowPlugin(makeDeps({ email: "a@b.c" }));
    await expect(plugin.createAdapter()).rejects.toThrow(
      "Sungrow iSolarCloud credentials incomplete",
    );
  });

  it("builds an adapter when config is complete, even with an unknown saved region", async () => {
    const plugin = new SungrowPlugin(
      makeDeps({
        email: "a@b.c",
        password: "pw",
        region: "mars",
        ps_id: "1234567",
      }),
    );
    const adapter = await plugin.createAdapter();
    expect(adapter.pollIntervalSeconds()).toBe(60);
  });

  it("reports a failed plant listing as an error result, not a throw", async () => {
    const plugin = new SungrowPlugin(makeDeps({}));
    const original = globalThis.fetch;
    globalThis.fetch = () => Promise.reject(new Error("network down"));
    try {
      const result = await plugin.listPlants({
        region: "australia",
        email: "a@b.c",
        password: "pw",
      });
      expect(result.success).toBe(false);
    } finally {
      globalThis.fetch = original;
    }
  });

  const credentials = {
    region: "australia" as const,
    email: "a@b.c",
    password: "pw",
  };

  it("fails the test for a plant that is not on the account", async () => {
    using detail = stub(
      SungrowClient.prototype,
      "getPlantDetail",
      () => Promise.resolve({}),
    );
    using plants = stub(
      SungrowClient.prototype,
      "getPlants",
      () => Promise.resolve([{ psId: "1234567", name: "Home" }]),
    );
    const result = await new SungrowPlugin(makeDeps({}))
      .testConnection({ ...credentials, psId: "7654321" });
    expect(plants.calls).toHaveLength(1);
    expect(detail.calls).toHaveLength(0);
    expect(result).toEqual({
      success: false,
      error: "Plant not found on this account",
    });
  });

  it("names the plant when the test passes", async () => {
    using plants = stub(
      SungrowClient.prototype,
      "getPlants",
      () => Promise.resolve([{ psId: "1234567", name: "Home" }]),
    );
    using detail = stub(
      SungrowClient.prototype,
      "getPlantDetail",
      () => Promise.resolve({}),
    );
    const result = await new SungrowPlugin(makeDeps({}))
      .testConnection({ ...credentials, psId: "1234567" });
    expect(plants.calls).toHaveLength(1);
    expect(detail.calls).toHaveLength(1);
    expect(result).toEqual({ success: true, systemName: "Home" });
  });

  it("tries a fresh login on the next setup click after a refused login", async () => {
    const clients: SungrowClient[] = [];
    using plants = stub(
      SungrowClient.prototype,
      "getPlants",
      function (this: SungrowClient) {
        clients.push(this);
        return Promise.reject(new SungrowAuthError("Login failed"));
      },
    );
    const plugin = new SungrowPlugin(makeDeps({}));
    await plugin.listPlants(credentials);
    await plugin.listPlants(credentials);
    expect(plants.calls).toHaveLength(2);
    expect(clients[0]).not.toBe(clients[1]);
  });
});
