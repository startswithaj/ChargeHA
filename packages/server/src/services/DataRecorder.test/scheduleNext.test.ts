import { afterEach, beforeEach, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { FakeTime } from "@std/testing/time";
import { stub } from "@std/testing/mock";
import type { AppDatabase } from "../../db/AppDatabase.ts";
import type { DataRecorder } from "../DataRecorder.ts";
import type { TypedEventEmitter } from "../TypedEventEmitter.ts";
import { Logger } from "../../lib/Logger.ts";
import { testable } from "../../test-helpers/Testable.ts";
import type { MockRecorderVehicleManager } from "../../test-helpers/MockRecorderVehicleManager.ts";
import {
  CHARGE_STATE,
  createDataRecorderHarness,
  ENERGY_DATA,
  feedEnergy,
} from "../../test-helpers/DataRecorderHarness.ts";

describe("DataRecorder", () => {
  const testLogger = new Logger("DataRecorder", "error");

  const storedIntervals = (
    database: AppDatabase,
    table: "energy_readings" | "vehicle_charge_readings",
  ): number[] =>
    (testable(database).sqlite.prepare(
      `SELECT interval_seconds FROM ${table} ORDER BY id`,
    ).all() as Array<{ interval_seconds: number }>).map((r) =>
      r.interval_seconds
    );

  let db: AppDatabase;
  let vehicleManager: MockRecorderVehicleManager;
  let emitter: TypedEventEmitter;
  let recorder: DataRecorder;

  beforeEach(async () => {
    ({ db, vehicleManager, emitter, recorder } =
      await createDataRecorderHarness(testLogger));
  });

  afterEach(async () => {
    await recorder.stop();
    db.close();
  });

  describe("scheduleNext", () => {
    it("uses custom interval from config", async () => {
      const fakeTime = new FakeTime();
      try {
        await db.setConfig("recording_interval_seconds", "30");
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        // Flush the getConfig promise
        await fakeTime.tickAsync(0);
        // After 29s, tick should not have fired
        await fakeTime.tickAsync(29_000);
        const readingsBefore = await db.getRecentReadings(10);
        expect(readingsBefore).toHaveLength(0);
        // At 30s, tick fires
        await fakeTime.tickAsync(1_000);
        // Flush the async tick
        await fakeTime.tickAsync(0);
        const readingsAfter = await db.getRecentReadings(10);
        expect(readingsAfter).toHaveLength(1);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("uses default interval when config returns null", async () => {
      const fakeTime = new FakeTime();
      try {
        // No config set — getConfig returns null, falls through to default 60s
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        await fakeTime.tickAsync(0);
        // At 59s, no tick
        await fakeTime.tickAsync(59_000);
        const readingsBefore = await db.getRecentReadings(10);
        expect(readingsBefore).toHaveLength(0);
        // At 60s, tick fires
        await fakeTime.tickAsync(1_000);
        await fakeTime.tickAsync(0);
        const readingsAfter = await db.getRecentReadings(10);
        expect(readingsAfter).toHaveLength(1);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("uses default interval when config returns invalid value", async () => {
      const fakeTime = new FakeTime();
      try {
        await db.setConfig("recording_interval_seconds", "notanumber");
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        await fakeTime.tickAsync(0);
        // NaN is not > 0 → DEFAULT → 60s
        await fakeTime.tickAsync(60_000);
        await fakeTime.tickAsync(0);
        const readings = await db.getRecentReadings(10);
        expect(readings).toHaveLength(1);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("uses default interval when getConfig throws", async () => {
      const fakeTime = new FakeTime();
      const originalGetConfig = db.getConfig.bind(db);
      const getConfigStub = stub(db, "getConfig", (key) => {
        if (key === "recording_interval_seconds") {
          return Promise.reject(new Error("DB error"));
        }
        return originalGetConfig(key);
      });
      try {
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        // Flush the rejected promise → catch branch
        await fakeTime.tickAsync(0);
        // Default 60s
        await fakeTime.tickAsync(60_000);
        await fakeTime.tickAsync(0);
        const readings = await db.getRecentReadings(10);
        expect(readings).toHaveLength(1);
      } finally {
        getConfigStub.restore();
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("uses default interval when config is negative", async () => {
      const fakeTime = new FakeTime();
      try {
        await db.setConfig("recording_interval_seconds", "-5");
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        await fakeTime.tickAsync(0);
        await fakeTime.tickAsync(59_000);
        expect(await db.getRecentReadings(10)).toHaveLength(0);
        await fakeTime.tickAsync(1_000);
        await fakeTime.tickAsync(0);
        expect(storedIntervals(db, "energy_readings")).toEqual([60]);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("uses default interval when config is not a whole number", async () => {
      const fakeTime = new FakeTime();
      try {
        await db.setConfig("recording_interval_seconds", "30.5");
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        await fakeTime.tickAsync(0);
        await fakeTime.tickAsync(59_000);
        expect(await db.getRecentReadings(10)).toHaveLength(0);
        await fakeTime.tickAsync(1_000);
        await fakeTime.tickAsync(0);
        expect(storedIntervals(db, "energy_readings")).toEqual([60]);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("stores the scheduled interval on energy and charge rows", async () => {
      const fakeTime = new FakeTime();
      try {
        await db.setConfig("recording_interval_seconds", "30");
        vehicleManager.setVehicleState("VIN1", CHARGE_STATE);
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        await fakeTime.tickAsync(0);
        await fakeTime.tickAsync(30_000);
        await fakeTime.tickAsync(0);
        expect(storedIntervals(db, "energy_readings")).toEqual([30]);
        expect(storedIntervals(db, "vehicle_charge_readings")).toEqual([30]);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });

    it("stores the interval a tick was scheduled with when config changes mid-wait", async () => {
      const fakeTime = new FakeTime();
      try {
        await db.setConfig("recording_interval_seconds", "30");
        feedEnergy(emitter, ENERGY_DATA);
        testable(recorder).scheduleNext();
        await fakeTime.tickAsync(0);
        await db.setConfig("recording_interval_seconds", "120");
        await fakeTime.tickAsync(30_000);
        await fakeTime.tickAsync(0);
        expect(storedIntervals(db, "energy_readings")).toEqual([30]);
      } finally {
        fakeTime.restore();
        await recorder.stop();
      }
    });
  });
});
