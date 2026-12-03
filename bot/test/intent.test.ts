import { describe, expect, it } from "vitest";
import { classifyByRule } from "../src/ai/intent";

/**
 * These cover the deterministic pass only. It is the path that runs when
 * Workers AI is unreachable, so it has to stand on its own.
 */
describe("classifyByRule", () => {
  const cases: Array<[string, string]> = [
    ["hi", "greeting"],
    ["Good morning", "greeting"],
    ["how far", "greeting"],
    ["help", "help"],
    ["1", "balance"],
    ["2", "redeem"],
    ["balance", "balance"],
    ["how many points do i have", "balance"],
    ["abeg what is my balance", "balance"],
    ["I want airtime", "redeem"],
    ["can i redeem now", "redeem"],
    ["send me recharge", "redeem"],
    ["i want to cash out", "redeem"],
    ["what is my referral code", "referral"],
    ["invite a friend", "referral"],
    ["show me my history", "history"],
    ["where is the nearest machine", "find_machine"],
    ["how does it work", "how_it_works"],
    ["what are green points", "how_it_works"],
    ["i just recycled", "claim"],
  ];

  for (const [text, expected] of cases) {
    it(`"${text}" -> ${expected}`, () => {
      expect(classifyByRule(text)?.intent).toBe(expected);
    });
  }

  it("prefers the question over the action when both words appear", () => {
    // "how does airtime work" is a question, not a request to spend points.
    expect(classifyByRule("how does airtime work")?.intent).toBe("how_it_works");
  });

  it("defers to the model when it genuinely cannot tell", () => {
    expect(classifyByRule("my machine ate my bottle and nothing happened")).toBeNull();
    expect(classifyByRule("")).toBeNull();
  });
});

import { looksLikeName } from "../src/flows/router";

describe("looksLikeName", () => {
  it("accepts real names", () => {
    for (const name of ["Amara", "Chukwuemeka", "Aisha Bello", "Ngozi", "my name is Tunde"]) {
      expect(looksLikeName(name), name).toBeTruthy();
    }
    expect(looksLikeName("my name is Tunde")).toBe("Tunde");
  });

  it("refuses requests that arrive while we are asking for a name", () => {
    // The onboarding trap: these used to become someone's display name.
    for (const text of ["I want airtime", "balance", "help", "how does it work", "redeem", "2"]) {
      expect(looksLikeName(text), text).toBeNull();
    }
  });

  it("refuses things that are not names at all", () => {
    for (const text of ["", "?", "what is this", "a".repeat(60), "one two three four five"]) {
      expect(looksLikeName(text), text).toBeNull();
    }
  });
});
