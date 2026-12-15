import { Badge } from "@radix-ui/themes";
import { CheckCircle } from "lucide-react";
import type { inferRouterOutputs } from "@trpc/server";
import type { SungrowAppRouter } from "../routerType.ts";
import { FormError, PluginTestRow } from "../../../hostUi.ts";

type SungrowTestResult = inferRouterOutputs<
  SungrowAppRouter
>["plugin"]["energy"]["sungrow_isolarcloud"]["testConnection"];

export function SungrowTestRow(
  { pending, disabled, onTest, result, error }: {
    pending: boolean;
    disabled: boolean;
    onTest: () => void;
    result?: SungrowTestResult;
    error?: string;
  },
) {
  const failure = error ??
    (result?.success === false ? result.error : undefined);
  return (
    <>
      <PluginTestRow
        pending={pending}
        disabled={disabled}
        onTest={onTest}
        status={result?.success && (
          <Badge color="green" variant="soft" size="2">
            <CheckCircle size={12} />Connected — {result.systemName}
          </Badge>
        )}
      />
      <FormError message={failure} />
    </>
  );
}
