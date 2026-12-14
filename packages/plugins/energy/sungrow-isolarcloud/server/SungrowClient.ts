import {
  aesDecrypt,
  aesEncrypt,
  APP_KEY,
  buildHeaders,
  randomAesKey,
  randomNonce,
} from "./SungrowProtocol.ts";
import { SUNGROW_REGIONS, type SungrowRegion } from "../shared/regions.ts";

export class SungrowAuthError extends Error {
  constructor(message: string, cause?: Error) {
    super(message, { cause });
    this.name = "SungrowAuthError";
  }
}

export class SungrowConnectionError extends Error {
  constructor(message: string, cause?: Error) {
    super(message, { cause });
    this.name = "SungrowConnectionError";
  }
}

export interface SungrowPlantSummary {
  psId: string;
  name: string;
}

const LOGIN_PATH = "/v1/userService/login";
const PLANT_LIST_PATH = "/v1/powerStationService/getPsList";
const PLANT_DETAIL_PATH = "/v1/powerStationService/getPsDetailWithPsType";

// iSolarCloud answers E00003 when the token must be renewed by logging in again.
const TOKEN_REJECTED = new Set(["E00003"]);

interface ClientLog {
  info(message: string): void;
  warn(message: string): void;
}

const LANG = "_en_US";

const REQUEST_TIMEOUT_MS = 10_000;

function requestSignal(caller?: AbortSignal): AbortSignal {
  const timeout = AbortSignal.timeout(REQUEST_TIMEOUT_MS);
  return caller ? AbortSignal.any([timeout, caller]) : timeout;
}

export class SungrowClient {
  private token: string | null = null;
  private userId = "";
  // Each rejected login spends one of the account's remain_times before
  // iSolarCloud locks it.
  private passwordRejected = false;
  private loginInFlight: Promise<void> | null = null;

  private readonly host: string;

  constructor(
    region: SungrowRegion,
    private readonly email: string,
    private readonly password: string,
    private readonly log?: ClientLog,
    private readonly keyFactory: () => string = randomAesKey,
  ) {
    this.host = SUNGROW_REGIONS[region];
  }

  private common(): Record<string, unknown> {
    return {
      appkey: APP_KEY,
      api_key_param: { timestamp: Date.now(), nonce: randomNonce() },
    };
  }

  private async post(
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const key = this.keyFactory();
    const text = await this.send(path, body, key, signal);
    try {
      return aesDecrypt(text, key);
    } catch (err) {
      throw new SungrowConnectionError(
        "iSolarCloud response could not be decrypted",
        err instanceof Error ? err : undefined,
      );
    }
  }

  private async send(
    path: string,
    body: Record<string, unknown>,
    key: string,
    signal?: AbortSignal,
  ): Promise<string> {
    try {
      const res = await fetch(`${this.host}${path}`, {
        method: "POST",
        headers: buildHeaders(key, this.userId),
        body: aesEncrypt(body, key),
        signal: requestSignal(signal),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new SungrowConnectionError(`iSolarCloud HTTP ${res.status}`);
      }
      return await res.text();
    } catch (err) {
      if (err instanceof SungrowConnectionError) throw err;
      throw new SungrowConnectionError(
        `iSolarCloud request failed: ${
          err instanceof Error ? err.message : err
        }`,
        err instanceof Error ? err : undefined,
      );
    }
  }

  private static succeeded(data: Record<string, unknown>): boolean {
    return data.result_msg === "success" || String(data.result_code) === "1";
  }

  async login(signal?: AbortSignal): Promise<void> {
    const data = await this.post(LOGIN_PATH, {
      ...this.common(),
      user_account: this.email,
      user_password: this.password,
    }, signal);
    const result = (data.result_data ?? {}) as Record<string, unknown>;
    const token = result.token;
    // The endpoint returns a success envelope even for bad credentials; the
    // real signal is login_state.
    const rejected = String(result.login_state) === "0";
    if (!SungrowClient.succeeded(data) || rejected || !token) {
      if (rejected) this.passwordRejected = true;
      const reason = rejected
        ? "email or password rejected"
        : data.result_msg ?? data.result_code;
      const msg = result.msg ?? reason;
      const remain = result.remain_times;
      const suffix = remain === undefined || remain === null || remain === ""
        ? ""
        : ` (${remain} attempt(s) remaining)`;
      throw new SungrowAuthError(`Login failed: ${msg}${suffix}`);
    }
    this.token = String(token);
    this.userId = String(result.user_id ?? "");
    this.log?.info("iSolarCloud login successful");
  }

  async request(
    path: string,
    body: Record<string, unknown>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    if (this.token === null) await this.sharedLogin(signal);
    const send = () =>
      this.post(path, {
        ...this.common(),
        user_id: this.userId,
        token: this.token,
        lang: LANG,
        ...body,
      }, signal);

    const first = await send();
    const data = TOKEN_REJECTED.has(String(first.result_code))
      ? await this.retryAfterRelogin(send, signal)
      : first;
    if (!SungrowClient.succeeded(data)) {
      throw new SungrowConnectionError(
        `iSolarCloud ${path} failed: ${data.result_msg ?? data.result_code}`,
      );
    }
    return data;
  }

  // Concurrent requests join one login so a wrong password costs one attempt.
  private sharedLogin(signal?: AbortSignal): Promise<void> {
    if (this.passwordRejected) {
      return Promise.reject(
        new SungrowAuthError(
          "iSolarCloud rejected the password — update the password in the Sungrow settings",
        ),
      );
    }
    this.loginInFlight ??= this.login(signal).finally(() => {
      this.loginInFlight = null;
    });
    return this.loginInFlight;
  }

  private async retryAfterRelogin(
    send: () => Promise<Record<string, unknown>>,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    this.log?.warn("iSolarCloud token rejected; re-logging in");
    this.token = null;
    await this.sharedLogin(signal);
    return await send();
  }

  async getPlants(): Promise<SungrowPlantSummary[]> {
    const data = await this.request(PLANT_LIST_PATH, { valid_flag: "1,3" });
    const result = (data.result_data ?? {}) as Record<string, unknown>;
    const list = Array.isArray(result.pageList) ? result.pageList : [];
    return list.map((raw) => {
      const p = raw as Record<string, unknown>;
      return {
        psId: String(p.ps_id ?? ""),
        name: String(p.ps_name ?? p.ps_short_name ?? p.ps_id ?? ""),
      };
    });
  }

  async getPlantDetail(
    psId: string,
    signal?: AbortSignal,
  ): Promise<Record<string, unknown>> {
    const data = await this.request(PLANT_DETAIL_PATH, {
      ps_id: String(psId),
      is_get_ps_level_data: "1",
      version_tag: "1",
      is_shut_down_flag: "1",
      is_get_hm_info: "1",
      func_code: "5",
    }, signal);
    return (data.result_data ?? {}) as Record<string, unknown>;
  }
}
