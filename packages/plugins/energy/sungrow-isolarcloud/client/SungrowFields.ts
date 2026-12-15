import type { inferRouterInputs } from "@trpc/server";
import type { SungrowAppRouter } from "../routerType.ts";
import type { PluginConfigField } from "../../../hostUi.ts";
import { parseRegion, SUNGROW_REGIONS } from "../shared/regions.ts";

export const SUNGROW_FIELDS: PluginConfigField[] = [
  {
    key: "sungrowRegion",
    label: "Server region",
    help: "The iSolarCloud server your account is on.",
    options: Object.keys(SUNGROW_REGIONS).map((value) => ({
      value,
      label: value[0].toUpperCase() + value.slice(1),
    })),
  },
  {
    key: "sungrowEmail",
    label: "Email",
    placeholder: "your@email.com",
    width: 220,
    required: true,
  },
  {
    key: "sungrowPassword",
    label: "Password",
    help: "The same login as the iSolarCloud app.",
    placeholder: "iSolarCloud password",
    secret: true,
    width: 220,
    required: true,
  },
  {
    key: "sungrowPsId",
    label: "Plant ID",
    help: "The plant ChargeHA reads. Use Load Plants to pick it.",
    placeholder: "1234567",
    width: 160,
    required: true,
  },
];

export type SungrowConnection = inferRouterInputs<
  SungrowAppRouter
>["plugin"]["energy"]["sungrow_isolarcloud"]["testConnection"];

export const connectionFrom = (
  values: Record<string, string>,
): SungrowConnection => ({
  region: parseRegion(values.sungrowRegion),
  email: values.sungrowEmail ?? "",
  password: values.sungrowPassword ?? "",
  psId: values.sungrowPsId ?? "",
});

export const isComplete = (c: SungrowConnection): boolean =>
  c.email !== "" && c.password !== "" && c.psId !== "";

export const sameConnection = (
  a: SungrowConnection | undefined,
  b: SungrowConnection,
): boolean =>
  a !== undefined &&
  (Object.keys(b) as Array<keyof SungrowConnection>).every((k) =>
    a[k] === b[k]
  );
