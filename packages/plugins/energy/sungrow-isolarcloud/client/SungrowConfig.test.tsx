import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../client/src/test-utils.tsx";
import {
  PluginSettingsHostProvider,
  type PluginSettingsState,
} from "../../../../client/src/components/pages/Settings/pluginSettingsHost.ts";
import { SungrowConfig } from "./SungrowConfig.tsx";

const mocks = vi.hoisted(() => ({
  save: vi.fn(),
  listPlants: vi.fn(),
  test: vi.fn(),
  plants: {
    data: undefined as unknown,
    isPending: false,
    isError: false,
    error: null as { message: string } | null,
  },
  testState: {
    isPending: false,
    isSuccess: false,
    isError: false,
    error: null as { message: string } | null,
    data: undefined as unknown,
    variables: undefined as unknown,
  },
}));

vi.mock("./trpc.ts", () => ({
  trpc: {
    useUtils: () => ({
      plugin: {
        energy: {
          sungrow_isolarcloud: { getConfig: { invalidate: vi.fn() } },
        },
      },
    }),
    plugin: {
      energy: {
        sungrow_isolarcloud: {
          getConfig: {
            useQuery: () => ({
              data: {
                sungrowRegion: "australia",
                sungrowEmail: "owner@example.com",
                sungrowPassword: "secret",
                sungrowPsId: "1234567",
              },
            }),
          },
          setConfig: { useMutation: () => ({ mutate: mocks.save }) },
          listPlants: {
            useMutation: () => ({ ...mocks.plants, mutate: mocks.listPlants }),
          },
          testConnection: {
            useMutation: () => ({ ...mocks.testState, mutate: mocks.test }),
          },
        },
      },
    },
  },
}));

describe("SungrowConfig", () => {
  const saved = {
    region: "australia",
    email: "owner@example.com",
    password: "secret",
    psId: "1234567",
  };

  const renderWithHost = () => {
    const host = { current: null as PluginSettingsState | null };
    renderWithProviders(
      <PluginSettingsHostProvider
        value={(state: PluginSettingsState | null) => {
          host.current = state;
        }}
      >
        <SungrowConfig />
      </PluginSettingsHostProvider>,
    );
    return host;
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.plants.data = undefined;
    Object.assign(mocks.testState, {
      isSuccess: false,
      data: undefined,
      variables: undefined,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("shows the saved values and masks the password", () => {
    renderWithHost();

    expect(screen.getByLabelText("Email")).toHaveValue("owner@example.com");
    expect(screen.getByLabelText("Password")).toHaveAttribute(
      "type",
      "password",
    );
    expect(screen.getByLabelText("Plant ID")).toHaveValue("1234567");
  });

  it("offers the server region as a dropdown with Australia selected", () => {
    renderWithHost();

    expect(screen.getByRole("combobox")).toHaveTextContent("Australia");
  });

  it("fills the plant ID from Load Plants and saves it through the host Save", () => {
    mocks.plants.data = {
      success: true,
      plants: [
        { psId: "1234567", name: "Home" },
        { psId: "2200011", name: "Shed" },
      ],
    };
    const host = renderWithHost();

    fireEvent.click(screen.getByRole("button", { name: "Use" }));

    expect(screen.getByLabelText("Plant ID")).toHaveValue("2200011");
    expect(host.current?.isDirty).toBe(true);
    expect(mocks.save).not.toHaveBeenCalled();

    act(() => host.current?.save());
    expect(mocks.save).toHaveBeenCalledWith(
      { sungrowPsId: "2200011" },
      expect.anything(),
    );
  });

  it("tests the edited values, not the saved ones", () => {
    renderWithHost();

    fireEvent.change(screen.getByLabelText("Plant ID"), {
      target: { value: "2200011" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Test Connection" }));

    expect(mocks.test).toHaveBeenCalledWith({ ...saved, psId: "2200011" });
  });

  it("hides a passed test once the values change", () => {
    Object.assign(mocks.testState, {
      isSuccess: true,
      data: { success: true, systemName: "Home" },
      variables: saved,
    });
    renderWithHost();

    expect(screen.getByText(/Connected — Home/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "changed" },
    });

    expect(screen.queryByText(/Connected/)).not.toBeInTheDocument();
  });
});
