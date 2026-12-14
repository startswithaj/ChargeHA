export type PublicKeyHosting = "" | "custom" | "tunnel";

/** Where Tesla fetches a partner's public key, relative to the key domain. */
export const WELL_KNOWN_PATH =
  ".well-known/appspecific/com.tesla.3p.public-key.pem";

/** The key domain is live state, never storage: custom mode trusts the saved
 *  domain; tunnel mode is only valid while the tunnel is actually up. */
export function resolvePublicKeyDomain(
  hosting: PublicKeyHosting,
  savedDomain: string | null,
  tunnelUrl: string | null,
): string | null {
  if (hosting === "tunnel") return tunnelUrl;
  return savedDomain || null;
}

// Tesla requires https, and registration strips only a well-formed `https?://`.
// Call on submit only: trimming trailing slashes per keystroke eats the `//`.
export function normalizeKeyDomain(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  const repaired = trimmed.replace(/^(https?):(?!\/\/)/i, "$1://");
  const withScheme = /^https?:\/\//i.test(repaired)
    ? repaired
    : `https://${repaired}`;
  return withScheme.replace(/^https?:\/\//i, "https://");
}
