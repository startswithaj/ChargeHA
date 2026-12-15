import { useRef, useState } from "react";
import { Text } from "@radix-ui/themes";
import { PluginFieldInputs } from "../../../hostUi.ts";
import { trpc } from "./trpc.ts";
import { PlantPicker } from "./PlantPicker.tsx";
import {
  connectionFrom,
  isComplete,
  SUNGROW_FIELDS,
  type SungrowConnection,
} from "./SungrowFields.ts";
import { SungrowTestRow } from "./SungrowTestRow.tsx";

export function SungrowForm(
  { initialRegion, initialEmail, initialPsId, onTestedChange }: {
    initialRegion: string;
    initialEmail: string;
    initialPsId: string;
    onTestedChange: (connection: SungrowConnection | null) => void;
  },
): JSX.Element {
  const [values, setValues] = useState<Record<string, string>>({
    sungrowRegion: initialRegion,
    sungrowEmail: initialEmail,
    sungrowPassword: "",
    sungrowPsId: initialPsId,
  });
  const revision = useRef(0);
  const test = trpc.plugin.energy.sungrow_isolarcloud.testConnection
    .useMutation();
  const connection = connectionFrom(values);

  const onChange = (key: string, value: string) => {
    revision.current++;
    setValues((current) => ({ ...current, [key]: value }));
    test.reset();
    onTestedChange(null);
  };

  const onTest = () => {
    const testedRevision = revision.current;
    onTestedChange(null);
    test.mutate(connection, {
      onSuccess: (data) => {
        if (data.success && revision.current === testedRevision) {
          onTestedChange(connection);
        }
      },
    });
  };

  return (
    <>
      <Text as="p" size="3" color="gray">
        Connect to your Sungrow inverter via the iSolarCloud API using your{" "}
        <strong>iSolarCloud</strong>{" "}
        account. Solar production is always available; grid and consumption
        readings require a compatible Sungrow meter.
      </Text>
      <PluginFieldInputs
        fields={SUNGROW_FIELDS}
        values={values}
        onChange={onChange}
        autoFocus
      />
      <PlantPicker
        {...connection}
        onSelect={(psId) => onChange("sungrowPsId", psId)}
      />
      <SungrowTestRow
        pending={test.isPending}
        disabled={!isComplete(connection)}
        onTest={onTest}
        result={test.data}
        error={test.isError ? test.error.message : undefined}
      />
    </>
  );
}
