import { Button } from "@radix-ui/themes";
import { DiscoveryResultList, FormError } from "../../../hostUi.ts";
import { trpc } from "./trpc.ts";

interface PlantOption {
  id: string;
  name: string;
}

/** Load Plants plus the list it fills; picking a plant sets the plant ID. */
export function PlantPicker(
  { email, password, psId, onSelect }: {
    email: string;
    password: string;
    psId: string;
    onSelect: (psId: string) => void;
  },
) {
  const listPlants = trpc.plugin.energy.sungrow_isolarcloud.listPlants
    .useMutation();
  const data = listPlants.data;
  const plants: PlantOption[] = data?.success
    ? data.plants.map((p) => ({ id: p.psId, name: p.name }))
    : [];
  const listFailure = data?.success === false ? data.error : null;
  const error = listPlants.error?.message ?? listFailure;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Button
          size="2"
          variant="soft"
          disabled={!email || !password || listPlants.isPending}
          onClick={() => listPlants.mutate({ email, password })}
        >
          {listPlants.isPending ? "Loading..." : "Load Plants"}
        </Button>
        <FormError message={error} />
      </div>
      <DiscoveryResultList
        results={plants}
        onUse={(plant: PlantOption) => onSelect(plant.id)}
        searched={data !== undefined && !error}
        selectedId={psId}
        emptyMessage="No plants found on this iSolarCloud account."
      />
    </>
  );
}
