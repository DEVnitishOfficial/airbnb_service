import { describe, expect, it } from "vitest";
import { formatMoney, formatRating, formatStayDate, formatTime, plural, toMinor } from "./format";

describe("money", () => {
  it("formats minor units in the locale's style", () => {
    expect(formatMoney(93150)).toBe("£931.50");
    expect(formatMoney(31000, { fractions: false })).toBe("£310");
    expect(formatMoney(146000, { currency: "EUR", locale: "de-DE" })).toBe("1.460,00\u00a0€");
    expect(formatMoney(158000, { currency: "USD", locale: "en-US" })).toBe("$1,580.00");
  });

  it("converts whole units to minor units without float drift", () => {
    expect(toMinor(310.5)).toBe(31050);
    expect(toMinor(0.1 + 0.2)).toBe(30);
    expect(toMinor(19.99) * 3).toBe(5997);
  });
});

describe("dates and times", () => {
  it("shows a stay date in the locale, independent of the time zone", () => {
    expect(formatStayDate("2027-09-12")).toBe("Sun 12 Sept");
    expect(formatStayDate("2027-09-12", "en-US")).toBe("Sun, Sep 12");
  });

  it("shows hotel times in 24 h for en-GB and 12 h for en-US", () => {
    expect(formatTime("15:00:00")).toBe("15:00");
    expect(formatTime("15:00:00", "en-US")).toBe("3:00 PM");
  });
});

describe("numbers", () => {
  it("shows ratings to two decimals", () => {
    expect(formatRating(4.5)).toBe("4.50");
  });

  it("picks the plural form", () => {
    expect(plural(1, "night", "nights")).toBe("night");
    expect(plural(3, "night", "nights")).toBe("nights");
  });
});
