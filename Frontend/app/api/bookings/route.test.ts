import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";

const createBooking = vi.fn();
const getToken = vi.fn();
vi.mock("@/lib/api/bookings", () => ({ createBooking }));
vi.mock("@/lib/session", () => ({ getToken }));

const { POST } = await import("./route");

function reserve(body: unknown, site = "same-origin") {
  return POST(
    new Request("http://localhost:3100/api/bookings", {
      method: "POST",
      headers: { "Content-Type": "application/json", "sec-fetch-site": site },
      body: JSON.stringify(body),
    }),
  );
}

const valid = {
  hotelId: 4,
  roomCategoryId: 3,
  checkIn: "2030-05-10",
  checkOut: "2030-05-12",
  guests: 2,
};

beforeEach(() => {
  vi.clearAllMocks();
  getToken.mockResolvedValue("jwt");
  createBooking.mockResolvedValue({
    bookingId: 11,
    bookingAmount: 50000,
    expiresAt: "2030-01-01T10:10:00Z",
  });
});

describe("POST /api/bookings", () => {
  it("holds the rooms as the signed-in guest and answers only the booking id", async () => {
    const response = await reserve(valid);
    const body = await response.json();

    expect(response.status).toBe(201);
    expect(body.data).toEqual({ bookingId: 11 });
    expect(createBooking).toHaveBeenCalledWith("jwt", {
      hotelId: 4,
      roomCategoryId: 3,
      checkInDate: "2030-05-10",
      checkOutDate: "2030-05-12",
      totalGuests: 2,
    });
  });

  it("asks a signed-out visitor to sign in", async () => {
    getToken.mockResolvedValue(undefined);
    const response = await reserve(valid);
    expect(response.status).toBe(401);
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("refuses a past or overlong stay before calling the gateway", async () => {
    for (const stay of [
      { checkIn: "2020-05-10", checkOut: "2020-05-12" },
      { checkIn: "2030-05-10", checkOut: "2030-07-10" },
    ]) {
      const response = await reserve({ ...valid, ...stay });
      expect(response.status).toBe(400);
    }
    expect(createBooking).not.toHaveBeenCalled();
  });

  it("passes a conflict through for the page to explain", async () => {
    createBooking.mockRejectedValue(new ApiError(409, "CONFLICT", "Just booked"));
    const response = await reserve(valid);
    expect(response.status).toBe(409);
  });

  it("refuses a cross-site request", async () => {
    const response = await reserve(valid, "cross-site");
    expect(response.status).toBe(403);
    expect(createBooking).not.toHaveBeenCalled();
  });
});
