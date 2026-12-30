import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { renderWithProviders } from "../../../../client/src/test-utils.tsx";
import { publicKeyHostingStep } from "./PublicKeyHostingStep.tsx";
import { trpc } from "./trpc.ts";
import { StepNextHarness } from "../../../../client/src/components/Wizard/steps/test-helpers/StepNextHarness.tsx";

const mocks = vi.hoisted(() => ({
  teslaSetConfigMutateAsync: vi.fn(),
  verifyHostingMutateAsync: vi.fn(),
}));

vi.mock("./trpc.ts", () => ({
  trpc: {
    plugin: {
      vehicle: {
        tesla: {
          getConfig: {
            useQuery: vi.fn(() => ({
              data: { ecPublicKeyPem: "", teslaPublicKeyDomain: "" },
              isLoading: false,
              error: null,
            })),
          },
          teslaStatus: {
            useQuery: vi.fn(() => ({
              data: { authenticated: false, keyPaired: null },
              isLoading: false,
            })),
          },
          setConfig: {
            useMutation: vi.fn(() => ({
              mutate: vi.fn(),
              mutateAsync: mocks.teslaSetConfigMutateAsync,
              isPending: false,
              isSuccess: false,
              isError: false,
              error: null,
              data: undefined,
              reset: vi.fn(),
            })),
          },
          verifyPublicKeyHosting: {
            useMutation: vi.fn(() => ({
              mutateAsync: mocks.verifyHostingMutateAsync,
            })),
          },
          tunnelStatus: {
            useQuery: vi.fn(() => ({
              data: { active: false, url: null },
              isLoading: false,
              refetch: vi.fn(),
            })),
          },
          startTunnel: {
            useMutation: vi.fn(() => ({
              mutate: vi.fn(),
              isPending: false,
              error: null,
            })),
          },
          stopTunnel: {
            useMutation: vi.fn(() => ({
              mutate: vi.fn(),
              isPending: false,
              error: null,
            })),
          },
        },
      },
    },
    useUtils: vi.fn(() => ({
      plugin: {
        vehicle: {
          tesla: {
            getConfig: {
              invalidate: vi.fn(),
            },
          },
        },
      },
    })),
  },
}));

vi.mock("../../../../client/src/hooks/useConfig.ts", () => ({
  useConfig: vi.fn(() => ({ config: {}, isLoading: false })),
}));

// ---- Tests ----

describe("PublicKeyHostingStep", () => {
  const TEST_PUBLIC_KEY =
    "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEtest\n-----END PUBLIC KEY-----";

  let originalFetch: typeof globalThis.fetch;

  function setTunnel(active: boolean, url: string | null): void {
    vi.mocked(trpc.plugin.vehicle.tesla.tunnelStatus.useQuery).mockReturnValue({
      data: { active, url },
      isLoading: false,
      refetch: vi.fn(),
    } as never);
  }

  beforeEach(() => {
    vi.clearAllMocks();
    originalFetch = globalThis.fetch;

    vi.mocked(trpc.plugin.vehicle.tesla.getConfig.useQuery).mockReturnValue({
      data: {
        teslaPublicKeyDomain: "https://chargeha.example.com",
        teslaPublicKeyHosting: "custom",
        ecPublicKeyPem: TEST_PUBLIC_KEY,
      },
      isLoading: false,
      error: null,
    } as never);

    setTunnel(false, null);

    mocks.teslaSetConfigMutateAsync.mockResolvedValue({});
    mocks.verifyHostingMutateAsync.mockResolvedValue({ verified: true });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    cleanup();
  });

  // ---- Initial render ----

  it("renders internet-accessible yes/no question", async () => {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    await waitFor(() => {
      expect(
        screen.getByText(/Yes — ChargeHA is internet-accessible/),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/No — ChargeHA runs on my local network only/),
      ).toBeInTheDocument();
    });
  });

  // ---- User interactions ----

  /** The Yes flow needs an origin Tesla could reach — jsdom's localhost
   *  origin correctly disables it, so stub a public https origin. */
  const stubPublicOrigin = () =>
    vi.stubGlobal("location", {
      origin: "https://chargeha.example.com",
    } as Location);

  it("hints that Tesla likely can't reach an unreachable browser origin", () => {
    // jsdom origin is http://localhost:3000 — unreachable from Tesla.
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    expect(screen.getByText(/likely can't fetch the key from this address/))
      .toBeInTheDocument();
    // Yes stays clickable — the hint advises, it doesn't block.
    expect(screen.getByLabelText("Yes, internet accessible"))
      .not.toHaveAttribute("aria-disabled", "true");
  });

  it("selecting Yes shows public key URL using browser origin", async () => {
    stubPublicOrigin();
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(
      screen.getByLabelText("Yes, internet accessible"),
    );

    const expectedOrigin = globalThis.location.origin;
    await waitFor(() => {
      expect(
        screen.getByText(
          `${expectedOrigin}/.well-known/appspecific/com.tesla.3p.public-key.pem`,
        ),
      ).toBeInTheDocument();
    });
  });

  it("selecting No shows 3 hosting method options", async () => {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(
      screen.getByLabelText("No, not internet accessible"),
    );

    await waitFor(() => {
      expect(screen.getByLabelText("Host it myself")).toBeInTheDocument();
      expect(screen.getByLabelText("Host on GitHub Pages")).toBeInTheDocument();
      expect(screen.getByLabelText("Set it up with AI")).toBeInTheDocument();
    });
  });

  it.each([
    ["Host it myself", /Host your public key on any static hosting service/],
    ["Host on GitHub Pages", /Host your public key on GitHub Pages/],
    ["Set it up with AI", /Copy this prompt and paste it into/],
  ])("%s shows method-specific instructions", async (label, expected) => {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(screen.getByLabelText("No, not internet accessible"));

    await waitFor(() => {
      expect(screen.getByLabelText(label)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText(label));

    await waitFor(() => {
      expect(screen.getByText(expected)).toBeInTheDocument();
    });
  });

  // ---- API calls ----

  it("verify (Yes flow) fetches public key URL and shows success", async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      text: () => Promise.resolve(TEST_PUBLIC_KEY),
    });
    globalThis.fetch = mockFetch;
    stubPublicOrigin();

    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(
      screen.getByLabelText("Yes, internet accessible"),
    );

    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Verify/ }))
        .toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Verify/ }));

    const expectedOrigin = globalThis.location.origin;
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledWith(
        `${expectedOrigin}/.well-known/appspecific/com.tesla.3p.public-key.pem`,
        { cache: "no-store" },
      );
    });

    await waitFor(() => {
      expect(
        screen.getByText("Public key verified successfully."),
      ).toBeInTheDocument();
    });
  });

  // ---- Tunnel behavior ----

  it("shows tunnel auto-display when tunnel is active", async () => {
    setTunnel(true, "https://test-tunnel.trycloudflare.com");

    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    await waitFor(() => {
      expect(
        screen.getByText(
          /Your public key is being served via the tunnel/,
        ),
      ).toBeInTheDocument();
    });

    // Yes/No cards should NOT be shown
    expect(
      screen.queryByLabelText("Yes, internet accessible"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("No, not internet accessible"),
    ).not.toBeInTheDocument();
  });

  it("shows the tunnel as a hosting option in No flow", async () => {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(screen.getByLabelText("No, not internet accessible"));

    await waitFor(() => {
      expect(screen.getByLabelText("Use a temporary tunnel"))
        .toBeInTheDocument();
      expect(screen.getByLabelText("Host on FleetKey.net")).toBeInTheDocument();
      expect(screen.getByLabelText("Host it myself")).toBeInTheDocument();
      expect(screen.getByLabelText("Host on GitHub Pages")).toBeInTheDocument();
      expect(screen.getByLabelText("Set it up with AI")).toBeInTheDocument();
    });
  });

  it("selecting tunnel option shows Start Tunnel button", async () => {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(screen.getByLabelText("No, not internet accessible"));

    await waitFor(() => {
      expect(screen.getByLabelText("Use a temporary tunnel"))
        .toBeInTheDocument();
    });

    fireEvent.click(screen.getByLabelText("Use a temporary tunnel"));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Start Tunnel/ }),
      ).toBeInTheDocument();
    });
  });

  // ---- API calls ----

  it("No flow: keeps the scheme's slashes while the domain is typed", async () => {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(screen.getByLabelText("No, not internet accessible"));
    await waitFor(() => {
      expect(screen.getByLabelText("Host on FleetKey.net")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("Host on FleetKey.net"));

    const input = await waitFor(() =>
      screen.getByPlaceholderText("https://example.com") as HTMLInputElement
    );
    Array.from("https://abc12.fleetkey.net").forEach((key) => {
      fireEvent.change(input, { target: { value: input.value + key } });
    });

    expect(input.value).toBe("https://abc12.fleetkey.net");
  });

  async function verifyCustomDomain(domain: string) {
    renderWithProviders(<StepNextHarness def={publicKeyHostingStep} />);

    fireEvent.click(screen.getByLabelText("No, not internet accessible"));
    await waitFor(() => {
      expect(screen.getByLabelText("Host on FleetKey.net")).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText("Host on FleetKey.net"));

    const input = await waitFor(() =>
      screen.getByPlaceholderText("https://example.com")
    );
    fireEvent.change(input, { target: { value: domain } });
    fireEvent.click(screen.getByRole("button", { name: /Verify/ }));
  }

  it("No flow: verify saves the domain, then has the server check it", async () => {
    const browserFetch = vi.fn();
    globalThis.fetch = browserFetch;

    await verifyCustomDomain("https://abc12.fleetkey.net");

    await waitFor(() => {
      expect(
        screen.getByText("Public key verified successfully."),
      ).toBeInTheDocument();
    });
    expect(mocks.teslaSetConfigMutateAsync).toHaveBeenCalledWith({
      teslaPublicKeyDomain: "https://abc12.fleetkey.net",
      teslaPublicKeyHosting: "custom",
    });
    expect(
      mocks.teslaSetConfigMutateAsync.mock.invocationCallOrder[0],
    ).toBeLessThan(mocks.verifyHostingMutateAsync.mock.invocationCallOrder[0]);
    // A browser fetch fails on hosts without CORS headers, e.g. fleetkey.net.
    expect(browserFetch).not.toHaveBeenCalled();
  });

  it("No flow: shows the server's reason when verification fails", async () => {
    mocks.verifyHostingMutateAsync.mockRejectedValue(
      new Error("https://x.fleetkey.net/... returned HTTP 404"),
    );

    await verifyCustomDomain("https://x.fleetkey.net");

    await waitFor(() => {
      expect(screen.getByText(/returned HTTP 404/)).toBeInTheDocument();
    });
  });
});
