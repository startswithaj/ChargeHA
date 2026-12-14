import { useState } from "react";
import {
  type PluginStepDef,
  Spinner,
  stepStyles as styles,
  type WizardNext,
} from "../../../hostUi.ts";
import { trpc } from "./trpc.ts";
import { SungrowForm } from "./SungrowForm.tsx";
import type { SungrowConnection } from "./SungrowFields.ts";

function sungrowNext(
  validated: SungrowConnection | null,
  save: (v: SungrowConnection) => Promise<void>,
): WizardNext {
  if (!validated) {
    return { kind: "blocked", reason: "Test the connection to continue" };
  }
  return {
    kind: "ready",
    hint: "Next saves your iSolarCloud settings",
    onNext: () => save(validated),
  };
}

export const sungrowSetupStep: PluginStepDef = {
  id: "sungrow-isolarcloud-setup",
  label: "Sungrow iSolarCloud Setup",
  useStep: () => {
    const { data: config } = trpc.plugin.energy.sungrow_isolarcloud.getConfig
      .useQuery();
    const saveMutation = trpc.plugin.energy.sungrow_isolarcloud.setConfig
      .useMutation();

    const [validated, setValidated] = useState<SungrowConnection | null>(
      null,
    );

    const save = async (v: SungrowConnection) => {
      await saveMutation.mutateAsync({
        sungrowRegion: v.region,
        sungrowEmail: v.email,
        sungrowPassword: v.password,
        sungrowPsId: v.psId,
      });
    };

    if (!config) return { next: sungrowNext(null, save), view: <Spinner /> };
    return {
      next: sungrowNext(validated, save),
      view: (
        <div className={styles.stepContainer}>
          <SungrowForm
            initialRegion={config.sungrowRegion}
            initialEmail={config.sungrowEmail}
            initialPsId={config.sungrowPsId}
            onTestedChange={setValidated}
          />
        </div>
      ),
    };
  },
};
