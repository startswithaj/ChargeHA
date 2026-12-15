import {
  normalizeKeyDomain,
  WELL_KNOWN_PATH,
} from "../shared/publicKeyDomain.ts";

const FETCH_TIMEOUT_MS = 10_000;

// Runs on the server because hosts like fleetkey.net send no CORS headers, so a
// browser fetch fails even when the key is served. Errors are shown to the user.
export async function verifyHostedPublicKey(
  domain: string,
  publicKey: string,
  fetchFn: typeof fetch = fetch,
): Promise<void> {
  const url = `${keyOrigin(domain)}/${WELL_KNOWN_PATH}`;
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

// Only the origin: Tesla looks for the key at the domain root, and a path or
// query in the saved domain would otherwise let it pick which URL gets fetched.
function keyOrigin(domain: string): string {
  try {
    return new URL(normalizeKeyDomain(domain)).origin;
  } catch {
    throw new Error(`"${domain}" is not a valid domain`);
  }
}
