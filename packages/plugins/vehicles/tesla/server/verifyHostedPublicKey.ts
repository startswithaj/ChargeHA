import {
  normalizeKeyDomain,
  WELL_KNOWN_PATH,
} from "../shared/publicKeyDomain.ts";

const FETCH_TIMEOUT_MS = 10_000;

/** Checks that `domain` serves `publicKey` where Tesla will look for it.
 *
 *  Runs on the server, not in the browser: hosts like fleetkey.net send no
 *  CORS headers, so a browser fetch fails with "Failed to fetch" even when the
 *  key is served correctly. Throws an Error whose message is shown to the user.
 */
export async function verifyHostedPublicKey(
  domain: string,
  publicKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const url = `${normalizeKeyDomain(domain)}/${WELL_KNOWN_PATH}`;
  const res = await fetchFn(url, {
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  }).catch((err: unknown) => {
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`Could not reach ${url}: ${reason}`);
  });
  if (!res.ok) {
    await res.body?.cancel();
    throw new Error(`${url} returned HTTP ${res.status}`);
  }
  // PEM whitespace and line endings are not significant to Tesla.
  const strip = (pem: string) => pem.replace(/\s+/g, "");
  if (strip(await res.text()) !== strip(publicKey)) {
    throw new Error(
      `The key at ${url} does not match the stored key. Check your hosting setup.`,
    );
  }
}
