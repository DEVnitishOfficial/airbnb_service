import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({
  serverConfig: { HOTEL_SERVICE_URL: "http://hotel-service:3001/" },
}));

import { assertServiceBaseUrl, hotelUrl } from "./hotelUrl";

describe("hotelUrl", () => {
  it("joins the configured base and the endpoint path without a double slash", () => {
    expect(hotelUrl("/api/v1/rooms/release")).toBe(
      "http://hotel-service:3001/api/v1/rooms/release",
    );
  });
});

describe("assertServiceBaseUrl", () => {
  it.each(["http://localhost:3001", "https://hotel.internal", "http://hotel-service:3001/"])(
    "accepts %s",
    (value) => {
      expect(() => assertServiceBaseUrl("HOTEL_SERVICE_URL", value)).not.toThrow();
    },
  );

  it.each([
    ["no scheme", "hotel-service:3001"],
    ["wrong scheme", "ftp://hotel-service"],
    ["not a URL", "not a url"],
    ["userinfo", "http://someone@hotel-service"],
    ["query", "http://hotel-service?x=1"],
    ["fragment", "http://hotel-service#x"],
  ])("rejects a value with %s, naming the variable", (_, value) => {
    expect(() => assertServiceBaseUrl("HOTEL_SERVICE_URL", value)).toThrow(/HOTEL_SERVICE_URL/);
  });
});
