import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { SungrowAdapter, toEnergyData } from "./SungrowAdapter.ts";
import { SungrowClient } from "./SungrowClient.ts";

describe("toEnergyData", () => {
  const pvOnlyPayload = {
    curr_power: { unit: "W", value: "0" },
    pv_power_map_virgin: { unit: "W", value: "0" },
    power_grid_power_map_virgin: { unit: "W", value: "--" },
    load_power_map: { unit: "", value: "--" },
    charging_discharging_power_map: { unit: "", value: "--" },
    battery_level_percent: "--",
  };

  const fullPayload = {
    curr_power: { unit: "W", value: "3100" },
    pv_power_map_virgin: { unit: "W", value: "3200.5" },
    power_grid_power_map_virgin: { unit: "W", value: "-900" },
    load_power_map: { unit: "W", value: "2300" },
    charging_discharging_power_map: { unit: "W", value: "500" },
    battery_level_percent: "87",
  };

  it("reads solar production from pv_power_map_virgin, rounded to watts", () => {
    expect(toEnergyData(fullPayload).solarProductionW).toBe(3201);
  });

  it("falls back to curr_power when pv_power_map_virgin is absent", () => {
    const d = toEnergyData({ curr_power: { unit: "W", value: "1500" } });
    expect(d.solarProductionW).toBe(1500);
  });

  it("converts kW readings to watts whatever the unit's case", () => {
    ["kW", "kw", "KW", "Kw"].forEach((unit) => {
      const d = toEnergyData({ curr_power: { unit, value: "0.916" } });
      expect(d.solarProductionW).toBe(916);
    });
  });

  it("converts MW to watts, and treats a missing or empty unit as watts", () => {
    expect(
      toEnergyData({ curr_power: { unit: "MW", value: "0.0012" } })
        .solarProductionW,
    ).toBe(1200);
    expect(
      toEnergyData({ curr_power: { unit: "", value: "916" } }).solarProductionW,
    ).toBe(916);
    expect(toEnergyData({ curr_power: { value: "916" } }).solarProductionW)
      .toBe(916);
  });

  it("ignores a field whose unit isn't power and falls back to the next one", () => {
    const d = toEnergyData({
      pv_power_map_virgin: { unit: "kWh", value: "12" },
      curr_power: { unit: "W", value: "916" },
    });
    expect(d.solarProductionW).toBe(916);
  });

  it("reads home usage from load_power_map_virgin before load_power_map", () => {
    const d = toEnergyData({
      load_power_map_virgin: { unit: "W", value: "450" },
      load_power_map: { unit: "kW", value: "0.4" },
    });
    expect(d.homeConsumptionW).toBe(450);
  });

  it("treats -- as missing and yields zeros, not NaN, on a PV-only site", () => {
    const d = toEnergyData(pvOnlyPayload);
    expect(d.solarProductionW).toBe(0);
    expect(d.gridPowerW).toBe(0);
    expect(d.homeConsumptionW).toBe(0);
  });

  it("reports battery fields as null when absent", () => {
    const d = toEnergyData(pvOnlyPayload);
    expect(d.batteryPowerW).toBe(null);
    expect(d.batterySoc).toBe(null);
  });

  it("maps battery fields when the site has a battery", () => {
    const d = toEnergyData(fullPayload);
    expect(d.batteryPowerW).toBe(500);
    expect(d.batterySoc).toBe(87);
  });

  it("maps grid and load when a meter is present", () => {
    const d = toEnergyData(fullPayload);
    expect(d.gridPowerW).toBe(-900);
    expect(d.homeConsumptionW).toBe(2300);
  });

  it("never reports gridVoltageV, which the payload does not carry", () => {
    expect(toEnergyData(fullPayload).gridVoltageV).toBe(null);
  });

  it("stamps lastUpdated as an ISO timestamp", () => {
    expect(toEnergyData(fullPayload).lastUpdated).toMatch(
      /^\d{4}-\d{2}-\d{2}T/,
    );
  });

  it("survives a completely empty payload", () => {
    const d = toEnergyData({});
    expect(d.solarProductionW).toBe(0);
    expect(d.batterySoc).toBe(null);
  });
});

describe("SungrowAdapter", () => {
  const fullPayload = {
    pv_power_map_virgin: { unit: "W", value: "3200.5" },
  };

  function fakeClient(detail: Record<string, unknown>): SungrowClient {
    return {
      getPlantDetail: () => Promise.resolve(detail),
    } as unknown as SungrowClient;
  }

  it("polls every 60 seconds", () => {
    expect(new SungrowAdapter(fakeClient({}), "1").pollIntervalSeconds())
      .toBe(60);
  });

  it("returns mapped realtime data", async () => {
    const adapter = new SungrowAdapter(fakeClient(fullPayload), "1234567");
    expect((await adapter.getRealtimeData()).solarProductionW).toBe(3201);
  });

  it("names the device after the plant id", async () => {
    const info = await new SungrowAdapter(fakeClient({}), "1234567")
      .getDeviceInfo();
    expect(info.name).toContain("1234567");
  });

  it("stops waiting on iSolarCloud when the poller cancels", async () => {
    const original = globalThis.fetch;
    globalThis.fetch =
      ((_input: string | URL | Request, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
          );
        })) as typeof fetch;
    try {
      const adapter = new SungrowAdapter(
        new SungrowClient("australia", "a@b.c", "pw"),
        "1234567",
      );
      const poll = new AbortController();
      const pending = adapter.getRealtimeData(poll.signal);
      poll.abort();
      await expect(pending).rejects.toThrow();
    } finally {
      globalThis.fetch = original;
    }
  });
});
