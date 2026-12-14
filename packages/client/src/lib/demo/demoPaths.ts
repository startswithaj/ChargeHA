// deno-lint-ignore-file custom-plugin-refs/no-plugin-refs -- this is the one
// central inventory of routes, so it necessarily names plugin paths.

// Declares only what needs human judgement: which query paths the demo
// deliberately does NOT serve (GATED) and which are known-but-not-yet-built
// (PENDING). The set of HANDLED paths is derived from the actual handler map
// (Object.keys), so it can never drift.
//
// devtools/demoCoverage.test.ts asserts handlers ∪ GATED ∪ PENDING equals the
// real merged router's query paths — add/remove a route anywhere and CI fails.
//
// Both arrays are `satisfies readonly QueryPath[]`: a typo or non-existent path
// is a compile error (QueryPath is derived from the real merged router type).
// The `readonly string[]` annotation keeps the export usable for runtime
// membership checks (e.g. GATED_QUERIES.includes(path)).

import type { MutationPath, QueryPath } from "./queryPaths.ts";

// Queries deliberately unreachable in demo (disabled plugins / features).
export const GATED_QUERIES: readonly string[] = [
  // Tesla — disabled in the wizard, no tesla vehicle ever exists.
  "plugin.vehicle.tesla.encryptionStatus",
  "plugin.vehicle.tesla.getConfig",
  "plugin.vehicle.tesla.charger.getConfig",
  "plugin.vehicle.tesla.listVehicles",
  "plugin.vehicle.tesla.proxyHealth",
  "plugin.vehicle.tesla.teslaStatus",
  "plugin.vehicle.tesla.teslaVehicles",
  // Fronius — disabled in the wizard, never the active adapter.
  "plugin.energy.fronius_local.getConfig",
  "plugin.energy.fronius_cloud.getConfig",
  // Setup tunnel — Tesla-only setup step, never reached.
  "plugin.vehicle.tesla.tunnelStatus",
  // Real charger hardware — disabled in the demo charger dropdown.
  "plugin.charger.tapo.getConfig",
  "plugin.charger.tapo.status",
  "plugin.charger.ocpp.getConfig",
  "plugin.charger.ocpp.status",
  // Enumerates the server's own network interfaces — nothing to report in a
  // browser-only demo.
  "plugin.charger.ocpp.pairingStatus",
  "plugin.charger.tapo.lanSubnets",
  "plugin.energy.fronius_local.lanSubnets",
] as const satisfies readonly QueryPath[];

// Queries known to exist but not yet implemented. Empty — all are handled.
export const PENDING_QUERIES: readonly string[] =
  [] as const satisfies readonly QueryPath[];

// Mutations deliberately unreachable in demo (disabled plugins / features).
export const GATED_MUTATIONS = [
  // Tesla — disabled in the wizard, no tesla vehicle ever exists.
  "plugin.vehicle.tesla.checkKeyPairing",
  "plugin.vehicle.tesla.generateKeys",
  "plugin.vehicle.tesla.getAuthUrl",
  "plugin.vehicle.tesla.importKeys",
  "plugin.vehicle.tesla.registerPartner",
  "plugin.vehicle.tesla.resetOnboarding",
  "plugin.vehicle.tesla.selectVehicle",
  "plugin.vehicle.tesla.selectVehicles",
  "plugin.vehicle.tesla.setConfig",
  "plugin.vehicle.tesla.charger.setConfig",
  "plugin.vehicle.tesla.verifyPublicKeyHosting",
  // Fronius — disabled in the wizard, never the active adapter.
  "plugin.energy.fronius_cloud.setConfig",
  "plugin.energy.fronius_cloud.testConnection",
  "plugin.energy.fronius_local.discover",
  "plugin.energy.fronius_local.setConfig",
  "plugin.energy.fronius_local.testConnection",
  // OIDC — disabled in demo (Feature.OidcAuth off).
  "auth.updateOidcConfig",
  "wizard.saveOidcConfig",
  "wizard.testOidcDiscovery",
  // Setup tunnel — Tesla-only setup step, never reached.
  "plugin.vehicle.tesla.startTunnel",
  "plugin.vehicle.tesla.stopTunnel",
  // Real charger hardware — disabled in the demo charger dropdown.
  "plugin.charger.tapo.setConfig",
  "plugin.charger.tapo.discover",
  "plugin.charger.tapo.testConnection",
  "plugin.charger.tapo.setPower",
  "plugin.charger.ocpp.setConfig",
  "plugin.charger.ocpp.testConnection",
  "charger.recover",
  "charger.softReset",
  // Pairing drives a real websocket handshake from real hardware.
  "plugin.charger.ocpp.beginPairing",
  "plugin.charger.ocpp.cancelPairing",
] as const satisfies readonly MutationPath[];

export type GatedMutationPath = typeof GATED_MUTATIONS[number];

// The handler map (handlers/mutations) is typed total over this, so a
// missing handler — or a new mutation neither gated nor handled — is a
// compile error. Deliberately no "pending" escape hatch.
export type RequiredMutationPath = Exclude<MutationPath, GatedMutationPath>;
