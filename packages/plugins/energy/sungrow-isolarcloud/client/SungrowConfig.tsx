import { Text } from "@radix-ui/themes";
import { PluginConfigForm } from "../../../hostUi.ts";
import { trpc } from "./trpc.ts";
import { PlantPicker } from "./PlantPicker.tsx";
import {
  connectionFrom,
  isComplete,
  sameConnection,
  SUNGROW_FIELDS,
  type SungrowConnection,
} from "./SungrowFields.ts";
import { SungrowTestRow } from "./SungrowTestRow.tsx";

function ConnectionTest({ values }: { values: Record<string, string> }) {
  const connection = connectionFrom(values);
  const test = trpc.plugin.energy.sungrow_isolarcloud.testConnection
    .useMutation();
  const tested: SungrowConnection | undefined = test.variables;
  const current = sameConnection(tested, connection);
  return (
    <SungrowTestRow
      pending={test.isPending}
      disabled={!isComplete(connection)}
      onTest={() => test.mutate(connection)}
      result={current ? test.data : undefined}
      error={current && test.isError ? test.error.message : undefined}
    />
  );
}

export function SungrowConfig(): JSX.Element | null {
  const { data } = trpc.plugin.energy.sungrow_isolarcloud.getConfig.useQuery();
  const utils = trpc.useUtils();
  const { mutate } = trpc.plugin.energy.sungrow_isolarcloud.setConfig
    .useMutation({
      onSuccess: () =>
        utils.plugin.energy.sungrow_isolarcloud.getConfig.invalidate(),
    });
  return (
    <PluginConfigForm
      data={data}
      fields={SUNGROW_FIELDS}
      onSave={mutate}
      renderHeader={(values, setValue) => (
        <>
          <Text size="1" color="gray">
            Uses your <strong>iSolarCloud</strong>{" "}
            account. Solar production is always available; grid and consumption
            readings require a compatible Sungrow meter.
          </Text>
          <PlantPicker
            {...connectionFrom(values)}
            onSelect={(psId) => setValue("sungrowPsId", psId)}
          />
        </>
      )}
      renderFooter={(values) => <ConnectionTest values={values} />}
    />
  );
}
