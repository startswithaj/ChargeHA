import type { inferRouterInputs } from "@trpc/server";
import type { SungrowAppRouter } from "../routerType.ts";
import type { PluginConfigField } from "../../../hostUi.ts";

export const SUNGROW_FIELDS: PluginConfigField[] = [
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
  a?.email === b.email && a.password === b.password && a.psId === b.psId;
