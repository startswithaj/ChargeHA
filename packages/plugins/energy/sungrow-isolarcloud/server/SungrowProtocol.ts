import {
  constants,
  createCipheriv,
  createDecipheriv,
  publicEncrypt,
} from "node:crypto";
import { Buffer } from "node:buffer";

// Only the Australian gateway has been tested. iSolarCloud runs one gateway per
// region (China, international, Europe, India); add them, with a region setting,
// as users on those servers confirm the plugin works. China's gateway also
// expects plant detail requests without func_code "5".
export const SUNGROW_HOST = "https://augateway.isolarcloud.com";

// App-level constants identifying the web client to iSolarCloud. These are not
// per-user secrets — they are the same for every caller of this API.
export const APP_KEY = "B0455FBE7AA0328DB57B59AA729F05D8";
const ACCESS_KEY = "9grzgbmxdsp3arfmmgq347xjbza4ysps";
// The web client advertises 200; the phone app sends 900.
const SYS_CODE = "200";

const PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCkecphb6vgsBx4LJknKKes+eyj
7+RKQ3fikF5B67EObZ3t4moFZyMGuuJPiadYdaxvRqtxyblIlVM7omAasROtKRht
gKwwRxo2a6878qBhTgUVlsqugpI/7ZC9RmO2Rpmr8WzDeAapGANfHN5bVr7G7GYG
wIrjvyxMrAVit/oM4wIDAQAB
-----END PUBLIC KEY-----
`;

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

function randomChars(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}

export function randomAesKey(): string {
  return "web" + randomChars(13);
}

export function randomNonce(): string {
  return randomChars(32);
}

export function aesEncrypt(payload: unknown, key: string): string {
  const cipher = createCipheriv("aes-128-ecb", Buffer.from(key, "utf8"), null);
  const out = Buffer.concat([
    cipher.update(JSON.stringify(payload), "utf8"),
    cipher.final(),
  ]);
  return out.toString("hex").toUpperCase();
}

export function aesDecrypt(hex: string, key: string): Record<string, unknown> {
  const decipher = createDecipheriv(
    "aes-128-ecb",
    Buffer.from(key, "utf8"),
    null,
  );
  const out = Buffer.concat([
    decipher.update(Buffer.from(hex, "hex")),
    decipher.final(),
  ]);
  return JSON.parse(out.toString("utf8")) as Record<string, unknown>;
}

export function rsaEncrypt(value: string): string {
  return publicEncrypt(
    { key: PUBLIC_KEY_PEM, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(value, "utf8"),
  ).toString("base64");
}

export function buildHeaders(
  key: string,
  userId: string,
): Record<string, string> {
  return {
    "content-type": "application/json;charset=UTF-8",
    "sys_code": SYS_CODE,
    "x-access-key": ACCESS_KEY,
    "x-random-secret-key": rsaEncrypt(key),
    "x-limit-obj": rsaEncrypt(userId),
  };
}
