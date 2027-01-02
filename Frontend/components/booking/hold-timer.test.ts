import { describe, expect, it } from "vitest";
import { formatCountdown } from "./hold-timer";

describe("formatCountdown", () => {
  it("shows minutes and seconds, and stops at zero", () => {
    expect(formatCountdown(582)).toBe("09:42");
    expect(formatCountdown(5)).toBe("00:05");
    expect(formatCountdown(-3)).toBe("00:00");
  });
});
