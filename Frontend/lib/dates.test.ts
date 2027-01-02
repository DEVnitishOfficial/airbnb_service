import { describe, expect, it } from "vitest";
import { addDays, earliestCheckIn, isIsoDay, nightsBetween, parseStay, stayNights } from "./dates";

describe("isIsoDay", () => {
  it("accepts real calendar days only", () => {
    expect(isIsoDay("2027-02-28")).toBe(true);
    expect(isIsoDay("2027-02-30")).toBe(false); // no such day
    expect(isIsoDay("2027-2-3")).toBe(false);
    expect(isIsoDay("2027-02-28T00:00:00Z")).toBe(false);
    expect(isIsoDay(20270228)).toBe(false);
  });
});

describe("stay arithmetic", () => {
  it("crosses month and year ends", () => {
    expect(addDays("2027-12-31", 1)).toBe("2028-01-01");
    expect(nightsBetween("2027-02-27", "2027-03-02")).toBe(3);
  });

  it("lists the nights of a stay, not the check-out day", () => {
    expect(stayNights("2027-09-12", "2027-09-15")).toEqual([
      "2027-09-12",
      "2027-09-13",
      "2027-09-14",
    ]);
  });

  it("is not shifted by daylight saving", () => {
    // UK clocks go forward on 28 Mar 2027
    expect(nightsBetween("2027-03-27", "2027-03-29")).toBe(2);
  });
});

describe("parseStay", () => {
  it("accepts a stay of 1 to 30 nights from today", () => {
    expect(parseStay("2027-01-10", "2027-01-11", "2027-01-10")).toEqual({
      checkIn: "2027-01-10",
      checkOut: "2027-01-11",
    });
    expect(parseStay("2027-01-10", "2027-02-09", "2027-01-10")).not.toBeNull(); // 30 nights
  });

  it("allows the visitor's today when the server's date is a day ahead", () => {
    // 01:00 UTC on 11 Jan is still 10 Jan in Los Angeles
    const earliest = earliestCheckIn(new Date("2027-01-11T01:00:00Z"));
    expect(earliest).toBe("2027-01-10");
    expect(parseStay("2027-01-10", "2027-01-11", earliest)).not.toBeNull();
    expect(parseStay("2027-01-09", "2027-01-10", earliest)).toBeNull();
  });

  it("refuses past, empty, reversed and overlong stays", () => {
    expect(parseStay("2027-01-09", "2027-01-11", "2027-01-10")).toBeNull();
    expect(parseStay("2027-01-12", "2027-01-12", "2027-01-10")).toBeNull();
    expect(parseStay("2027-01-12", "2027-01-11", "2027-01-10")).toBeNull();
    expect(parseStay("2027-01-10", "2027-02-10", "2027-01-10")).toBeNull(); // 31 nights
    expect(parseStay(undefined, "2027-01-11", "2027-01-10")).toBeNull();
    expect(parseStay("<script>", "2027-01-11", "2027-01-10")).toBeNull();
  });
});
