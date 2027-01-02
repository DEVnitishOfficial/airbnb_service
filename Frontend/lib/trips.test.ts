import { describe, expect, it } from "vitest";
import { bookingReference, canCancel, readPage, tripGroup } from "./trips";

const today = "2027-03-10";

describe("tripGroup", () => {
  it("keeps a stay upcoming until its check-out day", () => {
    expect(tripGroup({ status: "CONFIRMED", checkOutDate: "2027-03-11" }, today)).toBe("upcoming");
    expect(tripGroup({ status: "PENDING", checkOutDate: "2027-04-01" }, today)).toBe("upcoming");
    expect(tripGroup({ status: "CONFIRMED", checkOutDate: "2027-03-10" }, today)).toBe("past");
  });

  it("puts cancelled, expired and failed bookings apart, whatever their dates", () => {
    for (const status of ["CANCELLED", "EXPIRED", "FAILED"] as const) {
      expect(tripGroup({ status, checkOutDate: "2027-04-01" }, today)).toBe("closed");
    }
  });
});

describe("canCancel", () => {
  it("allows a hold or a confirmed stay until its check-in day", () => {
    expect(canCancel({ status: "CONFIRMED", checkInDate: "2027-03-11" }, today)).toBe(true);
    expect(canCancel({ status: "PENDING", checkInDate: "2027-03-11" }, today)).toBe(true);
    expect(canCancel({ status: "CONFIRMED", checkInDate: "2027-03-10" }, today)).toBe(false);
    expect(canCancel({ status: "CANCELLED", checkInDate: "2027-04-01" }, today)).toBe(false);
  });
});

describe("bookingReference", () => {
  it("pads the id", () => {
    expect(bookingReference(42)).toBe("SW-00042");
    expect(bookingReference(1234567)).toBe("SW-1234567");
  });
});

describe("readPage", () => {
  it("reads a whole page number from 1, and falls back to 1", () => {
    expect(readPage("3")).toBe(3);
    expect(readPage(["2", "5"])).toBe(2);
    expect(readPage("2.7")).toBe(2);
    for (const bad of [undefined, "", "0", "-1", "abc", "Infinity"]) {
      expect(readPage(bad)).toBe(1);
    }
  });
});
