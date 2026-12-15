import { afterEach, describe, it } from "@std/testing/bdd";
import { expect } from "@std/expect";
import { FakeTime } from "@std/testing/time";
import { aesDecrypt, aesEncrypt } from "./SungrowProtocol.ts";
import {
  SungrowAuthError,
  SungrowClient,
  SungrowConnectionError,
} from "./SungrowClient.ts";

describe("SungrowClient", () => {
  const KEY = "webTESTKEY123456".slice(0, 16);

  const loginOk = {
    result_code: "1",
    result_msg: "success",
    result_data: { login_state: "1", token: "TK", user_id: "42" },
  };

  function stubFetch(handler: (url: string, body: string) => unknown) {
    const original = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push(url);
      const payload = handler(url, String(init?.body ?? ""));
      return Promise.resolve(
        new Response(aesEncrypt(payload, KEY), { status: 200 }),
      );
    }) as typeof fetch;
    return {
      calls,
      restore: () => {
        globalThis.fetch = original;
      },
    };
  }

  function makeClient() {
    return new SungrowClient("australia", "a@b.c", "pw", undefined, () => KEY);
  }

  let stub: { calls: string[]; restore: () => void } | null = null;

  afterEach(() => {
    stub?.restore();
    stub = null;
  });

  it("logs in and stores the token", async () => {
    stub = stubFetch(() => loginOk);
    await makeClient().login();
    expect(stub.calls[0]).toBe(
      "https://augateway.isolarcloud.com/v1/userService/login",
    );
  });

  it("throws SungrowAuthError when login_state is 0, quoting remaining attempts", async () => {
    stub = stubFetch(() => ({
      result_code: "1",
      result_msg: "success",
      result_data: { login_state: "0", msg: "password error", remain_times: 3 },
    }));
    await expect(makeClient().login()).rejects.toThrow(SungrowAuthError);
  });

  it("encrypts the request body rather than sending plaintext", async () => {
    let seenBody = "";
    stub = stubFetch((_u, body) => {
      seenBody = body;
      return loginOk;
    });
    await makeClient().login();
    expect(seenBody).toMatch(/^[0-9A-F]+$/);
    expect(seenBody).not.toContain("a@b.c");
    expect(aesDecrypt(seenBody, KEY).user_account).toBe("a@b.c");
  });

  it("sends user_id, token and lang on authenticated calls", async () => {
    // The API rejects an authenticated body that carries only a token with
    // "ws.missing-parameter:user_id or org_id or ps_id or nmi".
    let authBody: Record<string, unknown> = {};
    stub = stubFetch((url, body) => {
      if (url.endsWith("/login")) return loginOk;
      authBody = aesDecrypt(body, KEY);
      return { result_code: "1", result_data: { pageList: [] } };
    });
    await makeClient().getPlants();
    expect(authBody.user_id).toBe("42");
    expect(authBody.token).toBe("TK");
    expect(authBody.lang).toBe("_en_US");
  });

  it("maps the plant list to psId/name pairs", async () => {
    stub = stubFetch((url) => {
      if (url.endsWith("/login")) return loginOk;
      return {
        result_code: "1",
        result_data: { pageList: [{ ps_id: 1234567, ps_name: "Home" }] },
      };
    });
    const plants = await makeClient().getPlants();
    expect(plants).toEqual([{ psId: "1234567", name: "Home" }]);
  });

  it("re-logs in once when the session has expired (E00003), then succeeds", async () => {
    let detailCalls = 0;
    stub = stubFetch((url) => {
      if (url.endsWith("/login")) return loginOk;
      detailCalls += 1;
      if (detailCalls === 1) {
        return { result_code: "E00003", result_msg: "er_token_login_invalid" };
      }
      return { result_code: "1", result_data: { curr_power: { value: "5" } } };
    });
    const detail = await makeClient().getPlantDetail("1234567");
    expect(detail.curr_power).toEqual({ value: "5" });
    expect(detailCalls).toBe(2);
  });

  it("says the credentials were rejected instead of quoting 'success'", async () => {
    stub = stubFetch(() => ({
      result_code: "1",
      result_msg: "success",
      result_data: { login_state: "0", remain_times: 2 },
    }));
    const err = await makeClient().login().catch((e: Error) => e);
    expect(err).toBeInstanceOf(SungrowAuthError);
    expect((err as Error).message).toBe(
      "Login failed: email or password rejected (2 attempt(s) remaining)",
    );
  });

  it("never logs in again once the password is rejected", async () => {
    stub = stubFetch(() => ({
      result_code: "1",
      result_msg: "success",
      result_data: { login_state: "0", msg: "password error" },
    }));
    const client = makeClient();
    await expect(client.getPlantDetail("1")).rejects.toThrow(SungrowAuthError);
    await expect(client.getPlantDetail("1")).rejects.toThrow(
      "update the password in the Sungrow settings",
    );
    expect(stub.calls.length).toBe(1);
  });

  it("shares one login between requests that start together", async () => {
    let logins = 0;
    stub = stubFetch((url) => {
      if (url.endsWith("/login")) {
        logins += 1;
        return loginOk;
      }
      return { result_code: "1", result_msg: "success", result_data: {} };
    });
    const client = makeClient();
    await Promise.all([client.getPlantDetail("1"), client.getPlants()]);
    expect(logins).toBe(1);
  });

  it("spends one attempt when requests that start together meet a wrong password", async () => {
    stub = stubFetch(() => ({
      result_code: "1",
      result_msg: "success",
      result_data: { login_state: "0" },
    }));
    const client = makeClient();
    const results = await Promise.allSettled([
      client.getPlantDetail("1"),
      client.getPlants(),
    ]);
    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    expect(stub.calls.length).toBe(1);
  });

  it("keeps trying to log in after a failure that isn't a rejected password", async () => {
    let loginCalls = 0;
    stub = stubFetch(() => {
      loginCalls += 1;
      return loginCalls === 1
        ? { result_code: "E900", result_msg: "system busy" }
        : loginOk;
    });
    const client = makeClient();
    await expect(client.login()).rejects.toThrow(SungrowAuthError);
    await client.login();
    expect(loginCalls).toBe(2);
  });

  it("gives up on a request iSolarCloud doesn't answer within 10 seconds", async () => {
    const time = new FakeTime();
    const original = globalThis.fetch;
    globalThis.fetch =
      ((_input: string | URL | Request, init?: RequestInit) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason),
          );
        })) as typeof fetch;
    try {
      const pending = makeClient().login();
      await time.tickAsync(10_001);
      await expect(pending).rejects.toThrow(SungrowConnectionError);
    } finally {
      globalThis.fetch = original;
      time.restore();
    }
  });
});
