export type PublicKeyHosting = "" | "custom" | "tunnel";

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

/** Normalise a user-typed key domain to a bare `https://host` origin.
 *
 *  Tesla requires https, and `TeslaService` registers the domain by stripping
 *  `^https?://` from this value — so anything that does not carry a well-formed
 *  scheme silently reaches Tesla with the scheme still attached and the
 *  registration fails. Hence the repair of `https:host` (a scheme that lost its
 *  slashes) and the scheme test on `://` rather than on the text "http", which
 *  also matches hostnames like `httpbin.org`.
 *
 *  Call this on submit, never per keystroke: stripping trailing slashes while
 *  someone is still typing eats the `//` of the scheme as they enter it.
 */
export function normalizeKeyDomain(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  // A scheme that lost its slashes, e.g. "https:example.com".
  const repaired = trimmed.replace(/^(https?):(?!\/\/)/i, "$1://");
  const withScheme = /^https?:\/\//i.test(repaired)
    ? repaired
    : `https://${repaired}`;
  // Tesla only accepts https-hosted keys.
  return withScheme.replace(/^http:\/\//i, "https://");
}
