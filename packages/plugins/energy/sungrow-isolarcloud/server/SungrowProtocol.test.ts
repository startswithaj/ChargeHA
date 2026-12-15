import { describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import {
  aesDecrypt,
  aesEncrypt,
  buildHeaders,
  randomAesKey,
  randomNonce,
  rsaEncrypt,
} from "./SungrowProtocol.ts";

describe("SungrowProtocol", () => {
  describe("randomAesKey", () => {
    it("returns a 16-char key prefixed with web", () => {
      const key = randomAesKey();
      expect(key.length).toBe(16);
      expect(key.startsWith("web")).toBe(true);
    });

    it("returns a different key each call", () => {
      expect(randomAesKey()).not.toBe(randomAesKey());
    });
  });

  describe("randomNonce", () => {
    it("returns 32 alphanumeric chars", () => {
      expect(randomNonce()).toMatch(/^[A-Za-z0-9]{32}$/);
    });
  });

  describe("aes round-trip", () => {
    it("encrypts to upper-case hex and decrypts back", () => {
      const key = randomAesKey();
      const hex = aesEncrypt({ ps_id: "1234567", n: 1 }, key);
      expect(hex).toMatch(/^[0-9A-F]+$/);
      expect(aesDecrypt(hex, key)).toEqual({ ps_id: "1234567", n: 1 });
    });

    it("produces a multiple of the 16-byte block size", () => {
      const AES_BLOCK_HEX_CHARS = 16 * 2;
      const key = randomAesKey();
      expect(aesEncrypt({ a: "x" }, key).length % AES_BLOCK_HEX_CHARS).toBe(0);
    });
  });

  describe("rsaEncrypt", () => {
    it("returns base64 that differs per call for the same input", () => {
      const a = rsaEncrypt("hello");
      const b = rsaEncrypt("hello");
      expect(a).toMatch(/^[A-Za-z0-9+/]+=*$/);
      // PKCS#1 v1.5 uses random padding, so ciphertexts differ
      expect(a).not.toBe(b);
    });
  });

  describe("buildHeaders", () => {
    it("carries the app constants and both RSA-wrapped headers", () => {
      const h = buildHeaders(randomAesKey(), "42");
      expect(h["content-type"]).toBe("application/json;charset=UTF-8");
      expect(h["sys_code"]).toBe("200");
      expect(h["x-access-key"]).toBe("9grzgbmxdsp3arfmmgq347xjbza4ysps");
      expect(h["x-random-secret-key"].length).toBeGreaterThan(0);
      expect(h["x-limit-obj"].length).toBeGreaterThan(0);
    });
  });
});
