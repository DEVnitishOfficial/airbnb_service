import { describe, expect, it } from "vitest";
import { formatCountdown, secondsLeft } from "./hold-timer";

describe("formatCountdown", () => {
  it("shows minutes and seconds, and stops at zero", () => {
    expect(formatCountdown(582)).toBe("09:42");
    expect(formatCountdown(5)).toBe("00:05");
    expect(formatCountdown(-3)).toBe("00:00");
  });
});

describe("secondsLeft", () => {
  const expiresAt = "2027-01-02T12:10:00.900Z";
  const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

  it("never reaches zero before the hold has ended", () => {
    // 0.8 s before the deadline, in the same whole second
    expect(secondsLeft(expiresAt, at("2027-01-02T12:10:00.100Z"))).toBe(1);
    expect(secondsLeft(expiresAt, at("2027-01-02T12:10:01.000Z"))).toBe(0);
  });

  it("counts whole seconds on an exact deadline", () => {
    expect(secondsLeft("2027-01-02T12:10:00Z", at("2027-01-02T12:09:18Z"))).toBe(42);
    expect(secondsLeft("2027-01-02T12:10:00Z", at("2027-01-02T12:10:00Z"))).toBe(0);
  });
});
