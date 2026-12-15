import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders } from "../../../../client/src/test-utils.tsx";
import { sungrowSetupStep } from "./SungrowSetupStep.tsx";

const mocks = vi.hoisted(() => ({
  config: undefined as Record<string, string> | undefined,
  saveAsync: vi.fn(),
  test: vi.fn(),
}));

vi.mock("./trpc.ts", () => ({
  trpc: {
    plugin: {
      energy: {
        sungrow_isolarcloud: {
          getConfig: {
            useQuery: () => ({ data: mocks.config }),
          },
          setConfig: {
            useMutation: () => ({ mutateAsync: mocks.saveAsync }),
          },
          listPlants: {
            useMutation: () => ({
              mutate: vi.fn(),
              data: undefined,
              isPending: false,
              isError: false,
              error: null,
            }),
          },
          testConnection: {
            useMutation: () => ({
              mutate: mocks.test,
              reset: vi.fn(),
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

describe("sungrowSetupStep", () => {
  function WizardHarness() {
    const step = sungrowSetupStep.useStep({
      onAdvance: vi.fn(),
      onBack: vi.fn(),
      onSkipTo: vi.fn(),
      onSkipToEnd: vi.fn(),
      chargerId: null,
      setChargerId: vi.fn(),
    });
    const next = step.next;
    return (
      <>
        {step.view}
        <button
          type="button"
          disabled={next.kind !== "ready"}
          onClick={() => {
            if (next.kind === "ready") void next.onNext();
          }}
        >
          Next
        </button>
      </>
    );
  }

  const nextButton = () => screen.getByRole("button", { name: "Next" });

  const passTest = () => {
    fireEvent.click(screen.getByRole("button", { name: "Test Connection" }));
    const options = mocks.test.mock.calls.at(-1)?.[1] as {
      onSuccess: (data: { success: boolean }) => void;
    };
    act(() => options.onSuccess({ success: true }));
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.saveAsync.mockResolvedValue(undefined);
    mocks.config = {
      sungrowRegion: "australia",
      sungrowEmail: "owner@example.com",
      sungrowPassword: "saved-secret",
      sungrowPsId: "1234567",
    };
  });

  it("waits for the saved settings before showing the form", () => {
    mocks.config = undefined;
    renderWithProviders(<WizardHarness />);

    expect(screen.queryByLabelText("Email")).not.toBeInTheDocument();
    expect(nextButton()).toBeDisabled();
  });

  afterEach(() => {
    cleanup();
  });

  it("starts from the saved email and plant but asks for the password again", () => {
    renderWithProviders(<WizardHarness />);

    expect(screen.getByLabelText("Email")).toHaveValue("owner@example.com");
    expect(screen.getByLabelText("Plant ID")).toHaveValue("1234567");
    expect(screen.getByLabelText("Password")).toHaveValue("");
    expect(nextButton()).toBeDisabled();
  });

  it("enables Next after a passed test and saves exactly the tested values", async () => {
    renderWithProviders(<WizardHarness />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });

    passTest();
    expect(nextButton()).toBeEnabled();

    await act(() => {
      fireEvent.click(nextButton());
    });

    expect(mocks.saveAsync).toHaveBeenCalledWith({
      sungrowRegion: "australia",
      sungrowEmail: "owner@example.com",
      sungrowPassword: "secret",
      sungrowPsId: "1234567",
    });
  });

  it("blocks Next again when a value changes after the test", () => {
    renderWithProviders(<WizardHarness />);
    fireEvent.change(screen.getByLabelText("Password"), {
      target: { value: "secret" },
    });
    passTest();

    fireEvent.change(screen.getByLabelText("Plant ID"), {
      target: { value: "2200011" },
    });

    expect(nextButton()).toBeDisabled();
    expect(mocks.saveAsync).not.toHaveBeenCalled();
  });
});
