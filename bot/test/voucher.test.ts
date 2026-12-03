import { describe, expect, it } from "vitest";
import vectors from "./vectors.json";
import {
  CODE_LEN,
  currentDay,
  deriveDeviceKey,
  EPOCH_SECONDS,
  extractCode,
  formatCode,
  hexToBytes,
  normaliseCode,
  verifyVoucher,
} from "../src/voucher";

const ROOT = hexToBytes(vectors.root_secret_hex);
// Vectors are signed at a fixed day; verify as if "now" were that same day.
const AT = EPOCH_SECONDS + vectors.cases[0]!.day * 86400 + 3600;
const MAX_AGE = 30;

const toHex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

describe("wire compatibility with rvm_api/app/voucher.py", () => {
  it("derives the same per-device keys", async () => {
    for (const [deviceId, expected] of Object.entries(vectors.device_keys)) {
      const key = await deriveDeviceKey(ROOT, Number(deviceId));
      expect(toHex(key), `device ${deviceId}`).toBe(expected);
    }
  });

  it("accepts every code the Python signer produced", async () => {
    for (const c of vectors.cases) {
      const res = await verifyVoucher(c.code, ROOT, MAX_AGE, AT);
      expect(res.ok, `${c.code} -> ${res.ok ? "" : res.error}`).toBe(true);
      if (!res.ok) continue;
      expect(res.claim).toMatchObject({
        deviceId: c.device_id,
        counter: c.counter,
        points: c.points,
        day: c.day,
      });
    }
  });

  it("accepts the hyphenated display form identically", async () => {
    for (const c of vectors.cases) {
      const res = await verifyVoucher(c.display, ROOT, MAX_AGE, AT);
      expect(res.ok).toBe(true);
      expect(formatCode(c.code)).toBe(c.display);
    }
  });

  it("survives the substitutions people actually make", async () => {
    const c = vectors.cases[1]!;
    // 0 -> O and 1 -> I/L are exactly why Crockford drops those letters.
    const mangled = c.display.replace(/0/g, "O").replace(/1/g, "I").toLowerCase();
    const res = await verifyVoucher(mangled, ROOT, MAX_AGE, AT);
    expect(res.ok).toBe(true);
  });
});

describe("rejection", () => {
  it("rejects a flipped character", async () => {
    const c = vectors.cases[1]!;
    const flipped = (c.code[0] === "2" ? "3" : "2") + c.code.slice(1);
    const res = await verifyVoucher(flipped, ROOT, MAX_AGE, AT);
    expect(res.ok).toBe(false);
  });

  it("rejects a valid code under a different root secret", async () => {
    const other = hexToBytes("ff".repeat(32));
    const res = await verifyVoucher(vectors.cases[1]!.code, other, MAX_AGE, AT);
    expect(res).toEqual({ ok: false, error: "bad_signature" });
  });

  it("rejects wrong lengths and out-of-alphabet characters", async () => {
    for (const bad of ["", "SHORT", "U".repeat(CODE_LEN), vectors.cases[0]!.code + "A"]) {
      const res = await verifyVoucher(bad, ROOT, MAX_AGE, AT);
      expect(res.ok, bad).toBe(false);
    }
    expect(normaliseCode("U".repeat(CODE_LEN))).toBeNull();
  });

  it("expires an old voucher and refuses a future-dated one", async () => {
    const c = vectors.cases[1]!;
    const old = AT + (MAX_AGE + 2) * 86400;
    expect(await verifyVoucher(c.code, ROOT, MAX_AGE, old)).toEqual({ ok: false, error: "expired" });

    const future = AT - 5 * 86400;
    expect(await verifyVoucher(c.code, ROOT, MAX_AGE, future)).toEqual({ ok: false, error: "expired" });
  });

  it("tolerates one day of clock skew on the machine", async () => {
    const c = vectors.cases[1]!;
    const slightlyAhead = AT - 86400;
    expect((await verifyVoucher(c.code, ROOT, MAX_AGE, slightlyAhead)).ok).toBe(true);
  });
});

describe("extractCode", () => {
  const code = vectors.cases[1]!.code;
  const display = vectors.cases[1]!.display;

  it("finds a code in the shapes people send", () => {
    expect(extractCode(code)).toBe(code);
    expect(extractCode(display)).toBe(code);
    expect(extractCode(`CLAIM ${display}`)).toBe(code);
    expect(extractCode(`hello my code is ${display} thanks`)).toBe(code);
    expect(extractCode(display.toLowerCase())).toBe(code);
  });

  it("returns null for chat with no code in it", () => {
    expect(extractCode("how many points do I have?")).toBeNull();
    expect(extractCode("")).toBeNull();
  });
});

describe("currentDay", () => {
  it("is zero at the epoch and advances daily", () => {
    expect(currentDay(EPOCH_SECONDS)).toBe(0);
    expect(currentDay(EPOCH_SECONDS + 86400 * 42 + 500)).toBe(42);
  });
});
