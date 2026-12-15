import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderWithProviders } from "../../../../client/src/test-utils.tsx";
import { SungrowForm } from "./SungrowForm.tsx";

const mocks = vi.hoisted(() => ({
  listPlantsMutate: vi.fn(),
  listPlantsState: {
    data: undefined as unknown,
    isPending: false,
    isError: false,
    error: null as { message: string } | null,
  },
  testMutate: vi.fn(),
  testReset: vi.fn(),
}));

vi.mock("./trpc.ts", () => ({
  trpc: {
    plugin: {
      energy: {
        sungrow_isolarcloud: {
          listPlants: {
            useMutation: () => ({
              mutate: mocks.listPlantsMutate,
              ...mocks.listPlantsState,
            }),
          },
          testConnection: {
            useMutation: () => ({
              mutate: mocks.testMutate,
              reset: mocks.testReset,
              data: undefined,
              isPending: false,
              isSuccess: false,
              isError: false,
              error: null,
            }),
          },
        },
      },
    },
  },
}));

describe("SungrowForm", () => {
  const renderForm = () =>
    renderWithProviders(
      <SungrowForm
        initialRegion="australia"
        initialEmail="owner@example.com"
        initialPsId=""
        onTestedChange={vi.fn()}
      />,
    );

  const fillPassword = () => {
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
  };

  const setPlants = (plants: Array<{ psId: string; name: string }>) => {
    mocks.listPlantsState.data = { success: true, plants };
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.listPlantsState.data = undefined;
    mocks.listPlantsState.isPending = false;
    mocks.listPlantsState.isError = false;
    mocks.listPlantsState.error = null;
  });

  afterEach(() => {
    cleanup();
  });

  it("renders email and password fields", () => {
    renderForm();

    expect(screen.getByLabelText("Email")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  it("Load Plants is disabled until email and password are filled", () => {
    renderForm();

    expect(screen.getByRole("button", { name: "Load Plants" })).toBeDisabled();

    fillPassword();

    expect(screen.getByRole("button", { name: "Load Plants" })).toBeEnabled();
  });

  it("Load Plants calls listPlants with the credentials", () => {
    renderForm();
    fillPassword();

    fireEvent.click(screen.getByRole("button", { name: "Load Plants" }));

    expect(mocks.listPlantsMutate).toHaveBeenCalledWith({
      region: "australia",
      email: "owner@example.com",
      password: "secret",
    });
  });

  it("lists the returned plants as rows with name, id and a Use button", () => {
    setPlants([
      { psId: "1234567", name: "Home" },
      { psId: "2200011", name: "Shed" },
    ]);

    renderForm();

    expect(screen.getByText("Home")).toBeInTheDocument();
    expect(screen.getByText("1234567")).toBeInTheDocument();
    expect(screen.getByText("Shed")).toBeInTheDocument();
    expect(screen.getByText("2200011")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Use" })).toHaveLength(2);
  });

  it("no plant rows before Load Plants returns", () => {
    renderForm();

    expect(screen.queryByRole("button", { name: "Use" }))
      .not.toBeInTheDocument();
  });

  it("shows the empty state when the account has no plants", () => {
    setPlants([]);

    renderForm();

    expect(screen.getByText("No plants found on this iSolarCloud account."))
      .toBeInTheDocument();
  });

  it("Test Connection sends the plant chosen with Use", async () => {
    setPlants([{ psId: "1234567", name: "Home" }]);

    renderForm();
    fillPassword();
    fireEvent.click(screen.getByRole("button", { name: "Use" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Test Connection" }))
        .toBeEnabled();
    });
    fireEvent.click(screen.getByRole("button", { name: "Test Connection" }));

    expect(mocks.testMutate).toHaveBeenCalledWith({
      region: "australia",
      email: "owner@example.com",
      password: "secret",
      psId: "1234567",
    }, expect.anything());
  });

  it("surfaces a listPlants failure", () => {
    mocks.listPlantsState.data = { success: false, error: "Login failed" };

    renderForm();

    expect(screen.getByText("Login failed")).toBeInTheDocument();
  });

  describe("tested connection", () => {
    type OnSuccess = (data: { success: boolean }) => void;
    const tested = {
      region: "australia",
      email: "owner@example.com",
      password: "secret",
      psId: "1234567",
    };

    const renderAndTest = () => {
      const onTestedChange = vi.fn();
      setPlants([{ psId: "1234567", name: "Home" }]);
      renderWithProviders(
        <SungrowForm
          initialRegion="australia"
          initialEmail="owner@example.com"
          initialPsId=""
          onTestedChange={onTestedChange}
        />,
      );
      fillPassword();
      fireEvent.click(screen.getByRole("button", { name: "Use" }));
      fireEvent.click(screen.getByRole("button", { name: "Test Connection" }));
      return onTestedChange;
    };

    const succeed = (call = 0) => {
      const options = mocks.testMutate.mock.calls[call][1] as {
        onSuccess: OnSuccess;
      };
      act(() => options.onSuccess({ success: true }));
    };

    it("reports the tested values, and withdraws them when a field changes", () => {
      const onTestedChange = renderAndTest();
      succeed();
      expect(onTestedChange).toHaveBeenLastCalledWith(tested);

      fireEvent.change(screen.getByLabelText("Password"), {
        target: { value: "changed" },
      });
      expect(onTestedChange).toHaveBeenLastCalledWith(null);
    });

    it("ignores a success that arrives after a field was edited", () => {
      const onTestedChange = renderAndTest();
      fireEvent.change(screen.getByLabelText("Email"), {
        target: { value: "other@example.com" },
      });
      succeed();
      expect(onTestedChange).not.toHaveBeenCalledWith(tested);
    });
  });
});
