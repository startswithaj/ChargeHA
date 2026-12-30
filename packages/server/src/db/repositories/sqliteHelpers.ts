import { sql } from "drizzle-orm";

/**
 * Build a safe SQLite datetime modifier string for timezone offsets.
 * Validates the input is a finite number to prevent injection via sql.raw().
 */
export function sqliteTimezoneOffset(tzOffsetHours: number) {
  assertFiniteOffset(tzOffsetHours);
  const sign = tzOffsetHours >= 0 ? "+" : "";
  return sql.raw(`'${sign}${tzOffsetHours} hours'`);
}

/**
 * Normalize an ISO/parseable datetime string into SQLite's stored format
 * (`YYYY-MM-DD HH:MM:SS` in UTC).
 *
 * Timestamp columns are written via `datetime('now')`, which produces a
 * space-separated UTC string with no timezone suffix. Comparing those values
 * against ISO strings like `2026-04-07T15:37:00.000Z` via drizzle's `gte`/`lte`
 * uses SQLite text collation, where ' ' (0x20) < 'T' (0x54). That makes
 * same-day bounds silently wrong (rows later in the day can compare as "less
 * than" a bound earlier in the day). Normalizing the bound to the same
 * format the column uses restores correct ordering.
 */
export function toSqliteDatetime(input: string): string {
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) {
    throw new Error(`Invalid datetime: ${input}`);
  }
  return d.toISOString().slice(0, 19).replace("T", " ");
}

// Compares the raw column so SQLite can use the timestamp index; wrapping it
// in date()/strftime() forces a full table scan on every call.
export function timestampInLocalDays(
  startDate: string,
  endDate: string,
  tzOffsetHours: number,
) {
  const from = localMidnightAsUtc(startDate, tzOffsetHours);
  const to = localMidnightAsUtc(nextDay(endDate), tzOffsetHours);
  return sql`timestamp >= ${from} AND timestamp < ${to}`;
}

export function timestampInLocalMonth(
  year: number,
  month: number,
  tzOffsetHours: number,
) {
  return timestampInLocalDays(
    isoDate(Date.UTC(year, month - 1, 1)),
    isoDate(Date.UTC(year, month, 0)),
    tzOffsetHours,
  );
}

export function timestampInLocalYear(year: number, tzOffsetHours: number) {
  return timestampInLocalDays(
    isoDate(Date.UTC(year, 0, 1)),
    isoDate(Date.UTC(year, 11, 31)),
    tzOffsetHours,
  );
}

function localMidnightAsUtc(date: string, tzOffsetHours: number): string {
  assertFiniteOffset(tzOffsetHours);
  return toSqliteDatetime(
    new Date(parseIsoDate(date) - tzOffsetHours * 3_600_000).toISOString(),
  );
}

function nextDay(date: string): string {
  return isoDate(parseIsoDate(date) + 86_400_000);
}

// Date.parse rolls invalid days over (2026-02-30 → 2026-03-02); the round
// trip rejects them instead.
function parseIsoDate(date: string): number {
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms) || isoDate(ms) !== date) {
    throw new Error(`Invalid date: ${date}`);
  }
  return ms;
}

function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function assertFiniteOffset(tzOffsetHours: number): void {
  if (!Number.isFinite(tzOffsetHours)) {
    throw new Error(`Invalid timezone offset: ${tzOffsetHours}`);
  }
}
