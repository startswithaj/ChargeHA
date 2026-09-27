import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import {
  normalizeKeyDomain,
  resolvePublicKeyDomain,
} from "./publicKeyDomain.ts";

describe("resolvePublicKeyDomain", () => {
  it("returns the saved domain in custom mode", () => {
    expect(
      resolvePublicKeyDomain("custom", "https://example.com", null),
    ).toBe("https://example.com");
  });

  it("ignores a running tunnel in custom mode", () => {
    expect(
      resolvePublicKeyDomain(
        "custom",
        "https://example.com",
        "https://abc.trycloudflare.com",
      ),
    ).toBe("https://example.com");
  });

  it("returns the live tunnel URL in tunnel mode", () => {
    expect(
      resolvePublicKeyDomain("tunnel", "", "https://abc.trycloudflare.com"),
    ).toBe("https://abc.trycloudflare.com");
  });

  it("returns null in tunnel mode when the tunnel is down", () => {
    expect(resolvePublicKeyDomain("tunnel", "", null)).toBeNull();
  });

  it("returns null when unset and no domain is saved", () => {
    expect(resolvePublicKeyDomain("", "", null)).toBeNull();
    expect(resolvePublicKeyDomain("", null, null)).toBeNull();
  });

  it("falls back to a saved domain when mode is unset (pre-migration data)", () => {
    expect(resolvePublicKeyDomain("", "https://example.com", null)).toBe(
      "https://example.com",
    );
  });
});

describe("normalizeKeyDomain", () => {
  it("keeps an https origin as-is", () => {
    expect(normalizeKeyDomain("https://example.com")).toBe(
      "https://example.com",
    );
  });

  it("adds https:// to a bare domain", () => {
    expect(normalizeKeyDomain("example.com")).toBe("https://example.com");
  });

  it("adds https:// to a host that merely starts with http", () => {
    // `startsWith("http")` matched hostnames, not just schemes, so httpbin.org
    // was left scheme-less and produced an invalid URL.
    expect(normalizeKeyDomain("httpbin.org")).toBe("https://httpbin.org");
  });

  it("repairs a scheme whose slashes were lost", () => {
    // The form stripped trailing slashes on every keystroke, so typing
    // "https://example.com" left "https:example.com" in state — which then
    // survived into config and broke the scheme-stripping on registration.
    expect(normalizeKeyDomain("https:example.com")).toBe(
      "https://example.com",
    );
  });

  it("strips trailing slashes", () => {
    expect(normalizeKeyDomain("https://example.com///")).toBe(
      "https://example.com",
    );
  });

  it("trims surrounding whitespace", () => {
    expect(normalizeKeyDomain("  example.com  ")).toBe("https://example.com");
  });

  it("upgrades http to https, which Tesla requires", () => {
    expect(normalizeKeyDomain("http://example.com")).toBe(
      "https://example.com",
    );
  });

  it("returns an empty string for empty input", () => {
    expect(normalizeKeyDomain("")).toBe("");
    expect(normalizeKeyDomain("   ")).toBe("");
  });

  it("produces a value the registration scheme-strip can handle", () => {
    // TeslaService sends `domain.replace(/^https?:\/\//, "")` to Tesla.
    const normalized = normalizeKeyDomain("https:example.com");
    expect(normalized.replace(/^https?:\/\//, "")).toBe("example.com");
  });
});
