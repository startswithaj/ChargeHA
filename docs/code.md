# ChargeHA — Codebase Reference

## Overview

**ChargeHA** is a solar-aware EV charging controller.

## Tech Stack

| Layer          | Technology                                                   |
| -------------- | ------------------------------------------------------------ |
| Runtime        | Deno                                                         |
| Server         | Hono                                                         |
| API            | tRPC v11, Zod (validation), SSE subscriptions (realtime)     |
| Database       | SQLite via `@db/sqlite` (JSR), Drizzle ORM, drizzle-kit      |
| Auth           | Argon2 (`@ts-rex/argon2`), oauth4webapi (OIDC)               |
| Client         | React 18, Vite 6, TypeScript                                 |
| UI             | Radix UI Themes, Lucide React (icons), CSS Modules           |
| Charts         | Recharts                                                     |
| Data fetching  | tRPC React Query (`@trpc/react-query`), TanStack React Query |
| Client testing | Vitest, React Testing Library, jsdom                         |
| Server testing | Deno built-in test runner, `@std/expect`, `@std/testing`     |
| Build          | Vite (client), Deno (server)                                 |
| Misc           | qrcode.react (QR codes)                                      |

Deno workspace with four members: `packages/shared/`, `packages/server/`,
`packages/client/`, `packages/plugins/`.

### Dev server flag

The client `dev` / `dev:demo` tasks pass `--unstable-no-legacy-abort`. Without
it, Vite's dev server throws uncaught `AbortError`s under Deno's legacy abort
behavior when the browser cancels in-flight requests (HMR, page reload, proxy) —
see denoland/deno#28632. Remove once this behavior becomes Deno's default.

## Project Structure

```
packages/shared/
  types.ts                   — All shared types (EnergyData, VehicleChargeState,
                               StatsResponse, Schedule, VehicleRow, ChargerRow, etc.)
  plugins.ts                 — The plugin contract (BasePlugin, VehiclePlugin,
                               ChargerPlugin, EnergyPlugin, middleware interfaces)
  schemas.ts                 — Zod schemas shared between server and client
  configSections.ts          — Config section definitions + key registry
  chargePower.ts             — Resolves charger voltage and phases; works out
                               power from current and current from power.
  round.ts                   — roundTo(value, decimals) for decimal rounding.
  engine/                    — Pure charging logic (ControllerEngine, SolarAllocator,
                               Trace, Steps, Schedules)
  simulation/                — Simulation helpers (solar curve generation, run harness)
  test-factories.ts          — Shared test factories (buildVehicleChargeState, etc.)
packages/plugins/
  componentRegistry.ts          — Client-side plugin component registry
  pluginOptions.ts              — Option metadata shapes a plugin uses to advertise
                                  itself to the wizard (kept out of componentRegistry,
                                  which imports every plugin)
  createPluginConfigProcedures.ts — Factory for plugin tRPC config procedures
  registerPlugins.ts            — Wires plugins into the server registries on boot
  energy/
    fronius-local/              — Fronius inverter (local HTTP) plugin
    fronius-cloud/              — Fronius Cloud API plugin
    goodwe-sems/                — GoodWe SEMS Portal (cloud) plugin
    sungrow-isolarcloud/        — Sungrow iSolarCloud (cloud) plugin
  vehicles/
    tesla/                      — Tesla Fleet API plugin (adapter, proxy, tokens, router)
    simulated/                  — Simulated vehicle for dev/demo
packages/server/src/
  main.ts                    — Entry point. The only file that names both the
                               server and the list of plugins, and wires them
                               together. Nothing imports it.
  healthcheck.ts             — Standalone health probe (used by Docker)
  bootstrap/                 — App creation, service wiring, lifecycle, and the
                               EnergyPluginRegistry / VehiclePluginRegistry that
                               core code uses to interact with plugins
  db/
    AppDatabase.ts           — AppDatabase class with query methods
    Schema.ts                — Drizzle ORM table definitions
    SqliteCompat.ts          — SQLite compatibility layer (@db/sqlite)
    Serialization.ts         — DB serialization helpers
    MigrationRunner.ts       — Runs Drizzle migrations on startup
    repositories/            — Query repositories (Config, Energy, Stats, Vehicle, etc.)
    seeds/                   — Seed data for development
  trpc/
    trpc.ts                  — tRPC init, TrpcContext interface, publicProcedure
    root.ts                  — createAppRouter merging core + plugin routers
    routers/                 — One file per domain (energy, vehicles, stats, etc.)
  routes/
    oidcAuth.ts              — OIDC authentication callback routes
  middleware/
    auth.ts                  — Authentication middleware
    rateLimit.ts             — Rate limiting middleware
  services/                  — One class per domain concern (ChargeController,
                               VehicleManager, ConfigService, etc.)
  lib/                       — Utilities (Logger, PluginDbLogger, Encryption, Geo,
                               Tariffs)
  test-helpers/              — Test factories and helpers for server tests
packages/client/src/
  App.tsx                    — Root component, routing
  trpc.ts                    — tRPC React client (createTRPCReact)
  components/pages/
    Dashboard/               — Real-time energy overview, vehicle list
    Stats/                   — Historical energy/charging charts
    Schedules/               — Charge schedule management
    Settings/                — Auth, inverter, tariff, notification, vehicle config
    Logs/                    — Controller/energy/vehicle logs
    Components/              — Style guide. Every shipped component on one page,
                               rendered from static fixtures (no network). At
                               /components — see docs/settings-ui.md for the rules.
  components/Wizard/         — First-run setup wizard (see Wizard Steps below)
  hooks/                     — React hooks (useVehicles, useStats, etc.)
  lib/                       — Client utilities (stores, tRPC setup, solar allocation)
  utils/                     — Formatting helpers
docker/                      — Dockerfile and entrypoint
drizzle/                     — Migration files and Drizzle config
devtools/
  db/                        — Database reset/seed/snapshot CLI (see devtools/db/README.md)
  lint-plugins/              — Custom Deno lint plugins (see devtools/lint-plugins/README.md)
  oidc/                      — Local OIDC provider for testing SSO (see devtools/oidc/README.md)
  quality/                   — Unused file check (see devtools/quality/README.md)
  sap-ocpp-simulator/        — Standalone OCPP charge point (see devtools/sap-ocpp-simulator/README.md)
  sim/                       — Charge simulators + analysis tools (see devtools/sim/README.md)
  sems-simulator/            — Fake GoodWe SEMS Portal API (see devtools/sems-simulator/README.md)
  tapo-simulator/            — Fake Tapo smart plug (see devtools/tapo-simulator/README.md)
docs/                        — Architecture docs, setup guides, design notes
```

## Plugin System

Adapters for vehicles and energy sources live in `packages/plugins/` as
self-contained plugins. Each plugin provides:

- **Server:** adapter implementation, config definition, optional tRPC router
- **Client:** wizard step definitions (registered via `componentRegistry.ts`)

Plugin registries (`VehiclePluginRegistry`, `EnergyPluginRegistry`) handle
discovery, initialization, lifecycle, and config key registration. Core code
should not reference specific plugin IDs — interact through registry interfaces.

Plugin routers are merged into the app router dynamically via
`createAppRouter(pluginRouters)` in `trpc/root.ts`.

A plugin's `index.ts` holds `export ... from` lines only. The class goes in a
file named after it, `GoodweSemsPlugin.ts`. Enforced by `no-plugin-index-code`.

## Package Dependencies

Imports flow one way. There are no exceptions.

```
main.ts  ──▶  server  ──▶  shared
   └─────▶  plugins  ──▶  server  ──▶  shared
```

- **`shared` imports nothing** from the other packages.
- **`plugins` can import `server`.** A plugin needs the app it plugs into —
  `Logger`, `PluginDbLogger`, `PluginDependencies` and `trpc.ts` are all fine to
  import.
- **`server` must never import `plugins`.** It reaches plugins through
  `@chargeha/shared/plugins` and the three registries instead.
- **Only the entrypoint imports both.** `packages/server/src/main.ts` names the
  server and the plugin list in the same file, which is safe because nothing
  imports it — a cycle needs an import back in, and an entrypoint has none.

When two packages import each other, that is a cycle. Cycles cause errors that
point at the wrong file, and they drag the whole server into the client's
bundle.

### Where to put a type

| The type is…                    | Put it in                |
| ------------------------------- | ------------------------ |
| Used by both server and plugins | `shared/plugins.ts`      |
| A DB row that a plugin is given | `shared/types.ts`        |
| Server code a plugin just uses  | `server/src/lib/`        |
| Used by one plugin only         | that plugin's own folder |

The test: if `server` needs a type in order to describe how plugins plug into
it, then both sides use that type, so it goes in `shared`. Put it in `plugins`
instead and `server` has to import `plugins` to compile — and now the two
packages import each other.

### Two mistakes that cause this

**1. A file that collects things also defines the type those things use.**

`componentRegistry.ts` imports every plugin's `wizardSteps.ts` to build the
registry. If `wizardSteps.ts` imports its option type back out of
`componentRegistry.ts`, those two files import each other. That is why the
option types live in `pluginOptions.ts` instead.

The same thing happens inside a single plugin. `index.ts` imports `router.ts`,
so `router.ts` must not import from `index.ts`. `import type` from the class's
own file is fine — it's erased. For a value, write out only the methods the
router calls:

```ts
// router.ts — NOT `import type { TeslaVehiclePlugin } from "./index.ts"`
interface TeslaRouterPlugin {
  readonly teslaService: TeslaService;
  generateKeys(): Promise<{ success: true; publicKey: string }>;
}
```

The plugin class already matches this, so nothing at the call site changes.

**2. Startup code importing the list of plugins.**

`bootstrap()` takes `registerPlugins` as an argument rather than importing it.
`packages/server/src/main.ts` is the only file allowed to name which plugins
exist.

**`import type` still counts.** TypeScript deletes those imports when it
compiles, so they cost nothing at runtime — but Deno and Vite still follow them
when working out which files belong to the project. A type-only import creates a
real cycle.

### Checking

`deno info --json <file>` lists every file that file imports, directly or
indirectly, including type-only imports. Follow those lists from both starting
points — `packages/server/src/main.ts` and
`packages/plugins/componentRegistry.ts` — since neither reaches the whole tree
alone. Both must report zero cycles.

## Wizard Steps

The first-run setup wizard (`components/Wizard/`) uses string-based step IDs
(not numeric indices) so steps can be composed dynamically from core steps and
plugin-contributed steps. Progress is persisted to the DB via tRPC and the
wizard can resume across sessions.

Step composition order:

1. **Core before:** Welcome → Authentication → Timezone → Vehicle Type
2. **Vehicle plugin steps** (e.g. Tesla: key gen, hosting, credentials, partner
   registration, authorization, vehicle selection, virtual key pairing)
3. **Core middle:** Inverter Type
4. **Energy plugin steps** (e.g. Fronius: inverter setup/discovery)
5. **Core after:** Home Location → Done

A demo shortcut creates a simulated vehicle and skips plugin-specific config.

## Key Patterns

- **Data flow:** Adapter → Poller → EventEmitter → Listeners / tRPC SSE → React
  Query → UI
- **Inter-service communication uses `TypedEventEmitter`** — pollers emit typed
  events and consumers subscribe via the shared event bus. Prefer the event bus
  over callbacks or direct method calls for cross-service data flow.
- **New types** go in `packages/shared/types.ts`
- **Zod schemas** go in `packages/shared/schemas.ts`
- **CSS Modules** for component styling (`*.module.css`)
- **Dependency injection** via `createApp(AppDependencies)` in `bootstrap/`
- **Tariffs & schedules are wall-clock times, not UTC** — stored as `HH:MM`
  strings in the user's configured timezone. DB timestamps are UTC. Avoid
  `Date.getHours()` / `Date.getDay()` for matching — convert to the configured
  timezone first.
- **SQLite compatibility layer** — Deno uses `@db/sqlite` (native FFI) but
  Drizzle ORM expects the `better-sqlite3` API. `SqliteCompat.ts` bridges the
  gap by wrapping `@db/sqlite` statements to provide `.raw()`, `.run()` return
  shapes, and `transaction()` with deferred/immediate/exclusive modes. The
  interface is defined in `packages/shared/database-driver.ts`
  (`DatabaseDriver`, `DatabaseStatement`) so alternative backends (e.g. WASM for
  the browser) can implement the same contract.
- **Prefer the Drizzle query builder over raw SQL** — use `.select()`,
  `.from()`, `.where()`, `.orderBy()` with typed column references and operators
  like `eq()`, `gte()`, `lte()`, `inArray()`, `max()`, etc. Reserve `sql`
  template literals for SQLite-specific functions that Drizzle can't express
  (e.g. `strftime()`, `datetime('now', ...)`, `SUM(CASE WHEN ...)`
  aggregations). Don't wrap simple column comparisons in `sql`datetime(col) >=
  datetime(val)`` when `gte(col, val)` works — timestamps are stored in ISO-8601
  format and compare lexicographically.

## Conventions

- **No empty-string sentinels** — absence is `null` (or `undefined`), never
  `""`. If a storage layer cannot hold null, the data layer converts at the
  boundary (e.g. absent config key ↔ `null`); application code never checks `""`
  to mean "not set".

### Server

- Services are classes with constructor-injected dependencies. New services are
  instantiated in `main.ts` and available on `TrpcContext`.
- When a service covers multiple concerns, split into a facade + sub-services
  (e.g. `AuthService` delegates to `AuthLocalService` and `AuthOIDCService`).
- tRPC routers are thin — validate input, call a service, return the result.
  Procedure handlers are capped at 15 lines and may not import `index.ts`.
  Enforced by `no-router-logic`.
- Core code should not reference specific plugin IDs. Use plugin registry
  interfaces. Plugins access the DB through `PluginDependencies`, not
  `AppDatabase` directly.
- **Core code must not name a plugin's config key either.** A plugin's config is
  its own; core code reading `"charger_id"` out of a row's JSON has hardcoded
  one plugin's schema. The plugin advertises the key instead, through the option
  metadata in `packages/plugins/pluginOptions.ts` — e.g. `identityConfigKey`,
  which the OCPP plugin sets to `"charger_id"` and
  `client/src/lib/chargePointIdentity.ts` reads back generically to show a
  charge point's own id. Add an accessor there rather than a string literal at
  the call site.

### Server: tRPC

- Most API endpoints are tRPC procedures in `packages/server/src/trpc/routers/`.
- Hono REST routes (`packages/server/src/routes/`) are used where raw HTTP
  access is needed (e.g. OIDC callbacks).

### Client

- Data fetching uses tRPC hooks: `trpc.someRouter.someQuery.useQuery()`.
- Mutations use `trpc.someRouter.someMutation.useMutation()`.

### Comments

- Default to no comment. Add one only for a non-obvious _why_, or a TODO/FIXME.
- Use short `//` line comments. No `/* */` blocks, no JSDoc.
- Don't restate what the code does or describe what it used to do.
- Don't remove existing comments that explain intent.

### Commits

- One line, no body, starting with a verb that ends in "s" (e.g.
  `fixes black bar behind the iOS status bar in dark mode`).

## Testing

Code changes should have test coverage. Server tests use Deno's built-in test
runner (`@std/testing/bdd`, `@std/expect`); client tests use Vitest with React
Testing Library.

### Server: Unit Tests

Test individual services by injecting dependencies. Use
`throwingMock<T>(label, overrides)` from `test-helpers/throwingMock.ts` — a
Proxy-based stub where unstubbed method calls throw
`"{label}.{method} was called but not stubbed"` instead of failing with
`undefined is not a function`. No `as unknown as T` double-casts.

```typescript
const energyManager = throwingMock<EnergyAdapterManager>(
  "EnergyAdapterManager",
  {
    reconfigureAndRestart: () => {
      reconfigureCalled = true;
    },
  },
);

const service = new ConfigService(db, energyManager, null, testLogger);
```

Use this for any interface stub — DB, registry, manager, adapter. Only the
methods the test actually exercises need to be supplied; everything else fails
loudly.

Use `testable()` from `test-helpers/Testable.ts` to access private methods in
tests without `as any` casts. Use `FakeTime` from `@std/testing/time` for
time-dependent tests.

### Server: Integration Tests

Use real class instances with an in-memory database
(`new AppDatabase(":memory:")`) to test full workflows across multiple services:

```typescript
db = new AppDatabase(":memory:");
await db.init();
const authService = new AuthService(
  db,
  null,
  logger,
  oidcService,
  configService,
  rateLimiter,
);
```

tRPC endpoints can be integration-tested by creating a real app and sending
requests:

```typescript
const app = createApp(makeDeps({ ... }));
const res = await app.fetch(new Request("http://localhost/trpc/health.encryption?input=%7B%7D&batch=1"));
```

### Client Tests

Use `renderWithProviders()` from `test-utils.tsx` to wrap components with
QueryClient, Theme, and ToastProvider.

Mock tRPC hooks via `vi.mock("../../trpc.ts")` — return stub `useQuery` /
`useMutation` results. Capture callbacks (like `onSuccess`) for later invocation
in tests:

```typescript
vi.mock("../../trpc.ts", () => ({
  trpc: {
    auth: {
      login: {
        useMutation: vi.fn((opts) => {
          capturedOnSuccess = opts?.onSuccess;
          return { mutate: mockMutate, isPending: false, error: null };
        }),
      },
    },
  },
}));
```

### Test Fixtures

Use the factory-with-overrides pattern. Shared factories live in
`packages/shared/test-factories.ts`, server-specific ones in
`packages/server/src/test-helpers/factories.ts`:

```typescript
const state = buildVehicleChargeState({ batteryLevel: 95, isCharging: true });
const energy = buildEnergyData({ solarProductionW: 3000 });
```

### Database in Tests

Use `:memory:` or a uniquely-named temporary file — don't use
`./data/chargeha.db` or let `DB_PATH` fall through to the default. Clean up any
database files created during tests.

## Quality Commands

Run before finishing any task:

```
deno task check:all — All checks + tests (fmt, lint, types, plugin-refs, unused, tests)
```

Other commands:

```
deno task test           — Run all tests (server + plugins + client)
deno task test:server    — Server + plugin unit tests (Deno)
deno task test:client    — Client unit tests (vitest, includes plugin UI)
deno check               — Type check all code
deno task fmt:check      — Check formatting
deno fmt                 — Auto-fix formatting
deno task lint           — Lint all code (includes custom plugins)
deno task check:unused   — No orphaned/unused source files
deno task build          — Build production client
```

### Devtools

See individual READMEs in each `devtools/` subdirectory for detailed usage:

- [Database CLI](../devtools/db/README.md) — reset, seed, and snapshot
  management
- [Lint Plugins](../devtools/lint-plugins/README.md) — custom Deno lint rules
- [OIDC Provider](../devtools/oidc/README.md) — local identity provider for
  testing SSO
- [Quality Checks](../devtools/quality/README.md) — unused file detection
- [Simulators](../devtools/sim/README.md) — solar and charge simulations
- [SEMS Simulator](../devtools/sems-simulator/README.md) — fake GoodWe SEMS
  Portal API
- [OCPP Simulator](../devtools/sap-ocpp-simulator/README.md) — standalone charge
  point for local development
- [Tapo Simulator](../devtools/tapo-simulator/README.md) — fake smart plug for
  local development

## Lint

Lint config lives in `deno.json` (`lint.rules`). Project-specific rules —
`no-imperative-loops`, `no-let`, `no-foreach-mutation`, `no-plugin-refs` — are
documented in
[`devtools/lint-plugins/README.md`](../devtools/lint-plugins/README.md).

The Deno built-in `no-non-null-assertion` rule is opted in (on top of the
`recommended` tag). When you need to narrow `T | null | undefined` in tests, use
`assertExists(x)` from `@std/assert` instead of `x!`.
