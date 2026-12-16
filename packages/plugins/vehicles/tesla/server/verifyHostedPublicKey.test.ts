import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { verifyHostedPublicKey } from "./verifyHostedPublicKey.ts";

describe("verifyHostedPublicKey", () => {
  const KEY =
    "-----BEGIN PUBLIC KEY-----\nMFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEtest\n-----END PUBLIC KEY-----";
  const urlFor = (host: string) =>
    `https://${host}/.well-known/appspecific/com.tesla.3p.public-key.pem`;

  function respondWith(body: string, status = 200) {
    const calls: string[] = [];
    const fetchFn = ((input: string | URL | Request) => {
      calls.push(String(input));
      return Promise.resolve(new Response(body, { status }));
    }) as typeof fetch;
    return { fetchFn, calls };
  }

  it("fetches the well-known path on the normalised domain", async () => {
    const { fetchFn, calls } = respondWith(KEY);
    await verifyHostedPublicKey("abc12.fleetkey.net/", KEY, fetchFn);
    expect(calls).toEqual([urlFor("abc12.fleetkey.net")]);
  });

  it("ignores any path or query in the saved domain", async () => {
    const { fetchFn, calls } = respondWith(KEY);
    await verifyHostedPublicKey(
      "http://192.168.1.10:8123/api/states?x=",
      KEY,
      fetchFn,
    );
    expect(calls).toEqual([urlFor("192.168.1.10:8123")]);
  });

  it("rejects a domain that is not a valid URL", async () => {
    const { fetchFn, calls } = respondWith(KEY);
    await expect(verifyHostedPublicKey("not a domain", KEY, fetchFn))
      .rejects.toThrow('"not a domain" is not a valid domain');
    expect(calls).toEqual([]);
  });

  it("accepts a key that differs only in line endings and whitespace", async () => {
    const { fetchFn } = respondWith(`${KEY.replaceAll("\n", "\r\n")}\n`);
    await verifyHostedPublicKey("https://a.example", KEY, fetchFn);
  });

  it("rejects a different key", async () => {
    const { fetchFn } = respondWith(KEY.replace("test", "other"));
    await expect(verifyHostedPublicKey("https://a.example", KEY, fetchFn))
      .rejects.toThrow("does not match the stored key");
  });

  it("reports the HTTP status when the key is not served", async () => {
    const { fetchFn } = respondWith("not found", 404);
    await expect(verifyHostedPublicKey("https://a.example", KEY, fetchFn))
      .rejects.toThrow(`${urlFor("a.example")} returned HTTP 404`);
  });

  it("names the URL when the host cannot be reached", async () => {
    const fetchFn =
      (() => Promise.reject(new TypeError("dns error"))) as typeof fetch;
    await expect(verifyHostedPublicKey("https://a.example", KEY, fetchFn))
      .rejects.toThrow(`Could not reach ${urlFor("a.example")}: dns error`);
  });
});
