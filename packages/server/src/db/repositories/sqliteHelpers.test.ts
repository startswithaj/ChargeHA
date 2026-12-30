import { afterEach, beforeEach, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { type SQL, sql } from "drizzle-orm";
import { AppDatabase } from "../AppDatabase.ts";
import {
  timestampInLocalDays,
  timestampInLocalMonth,
  timestampInLocalYear,
  toSqliteDatetime,
} from "./sqliteHelpers.ts";

describe("toSqliteDatetime", () => {
  it("converts ISO UTC string to SQLite datetime format", () => {
    expect(toSqliteDatetime("2026-04-07T15:37:00.000Z"))
      .toBe("2026-04-07 15:37:00");
  });

  it("strips sub-second precision", () => {
    expect(toSqliteDatetime("2026-04-07T15:37:00.123456Z"))
      .toBe("2026-04-07 15:37:00");
  });

  it("converts offset-bearing ISO strings to UTC", () => {
    expect(toSqliteDatetime("2026-04-08T01:37:00+10:00"))
      .toBe("2026-04-07 15:37:00");
  });

  it("throws on unparseable input", () => {
    expect(() => toSqliteDatetime("not a date")).toThrow(/Invalid datetime/);
  });
});

describe("local day ranges", () => {
  let db: AppDatabase;

  beforeEach(async () => {
    db = new AppDatabase(":memory:");
    await db.init();
  });

  afterEach(() => {
    db.close();
  });

  const matching = async (where: SQL, timestamps: string[]) => {
    await Promise.all(timestamps.map((ts) =>
      db.db.run(sql`
        INSERT INTO energy_readings
          (timestamp, solar_production_w, grid_power_w, home_consumption_w)
        VALUES (${ts}, 0, 0, 0)
      `)
    ));
    const rows = await db.db.all<{ timestamp: string }>(
      sql`SELECT timestamp FROM energy_readings WHERE ${where} ORDER BY timestamp`,
    );
    return rows.map((r) => r.timestamp);
  };

  const secondBefore = (ts: string) =>
    toSqliteDatetime(
      new Date(Date.parse(`${ts.replace(" ", "T")}Z`) - 1000).toISOString(),
    );

  [
    {
      label: "positive offset",
      offset: 10,
      date: "2026-12-30",
      from: "2026-12-29 14:00:00",
      to: "2026-12-30 14:00:00",
    },
    {
      label: "negative offset",
      offset: -5,
      date: "2026-03-10",
      from: "2026-03-10 05:00:00",
      to: "2026-03-11 05:00:00",
    },
    {
      label: "half-hour offset",
      offset: 9.5,
      date: "2026-12-30",
      from: "2026-12-29 14:30:00",
      to: "2026-12-30 14:30:00",
    },
  ].forEach(({ label, offset, date, from, to }) => {
    it(`covers one local day with a ${label}`, async () => {
      const result = await matching(
        timestampInLocalDays(date, date, offset),
        [secondBefore(from), from, secondBefore(to), to],
      );
      expect(result).toEqual([from, secondBefore(to)]);
    });
  });

  it("includes the whole end day of a multi-day range", async () => {
    const result = await matching(
      timestampInLocalDays("2026-12-01", "2026-12-03", 0),
      [
        "2026-11-30 23:59:59",
        "2026-12-01 00:00:00",
        "2026-12-03 23:59:59",
        "2026-12-04 00:00:00",
      ],
    );
    expect(result).toEqual(["2026-12-01 00:00:00", "2026-12-03 23:59:59"]);
  });

  it("covers a leap-year February", async () => {
    const result = await matching(
      timestampInLocalMonth(2028, 2, 10),
      [
        "2028-01-31 13:59:59",
        "2028-01-31 14:00:00",
        "2028-02-29 13:59:59",
        "2028-02-29 14:00:00",
      ],
    );
    expect(result).toEqual(["2028-01-31 14:00:00", "2028-02-29 13:59:59"]);
  });

  it("covers a whole local year", async () => {
    const result = await matching(
      timestampInLocalYear(2026, 10),
      [
        "2025-12-31 13:59:59",
        "2025-12-31 14:00:00",
        "2026-12-31 13:59:59",
        "2026-12-31 14:00:00",
      ],
    );
    expect(result).toEqual(["2025-12-31 14:00:00", "2026-12-31 13:59:59"]);
  });

  it("lets SQLite use the timestamp index", async () => {
    const plan = await db.db.all<{ detail: string }>(sql`
      EXPLAIN QUERY PLAN SELECT * FROM energy_readings
      WHERE ${timestampInLocalDays("2026-12-30", "2026-12-30", 10)}
    `);
    expect(plan.map((p) => p.detail).join(" "))
      .toContain("USING INDEX idx_energy_readings_timestamp");
  });

  it("rejects a day that does not exist", () => {
    expect(() => timestampInLocalDays("2026-02-30", "2026-02-30", 10))
      .toThrow(/Invalid date/);
  });

  it("rejects a non-finite offset", () => {
    expect(() => timestampInLocalDays("2026-12-30", "2026-12-30", NaN))
      .toThrow(/Invalid timezone offset/);
  });
});
