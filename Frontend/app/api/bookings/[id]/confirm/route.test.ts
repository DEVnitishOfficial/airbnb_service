import { beforeEach, describe, expect, it, vi } from "vitest";

const getTrip = vi.fn();
const confirmBooking = vi.fn();
const getToken = vi.fn();
vi.mock("@/lib/api/bookings", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/bookings")>("@/lib/api/bookings");
  return { publicTrip: actual.publicTrip, getTrip, confirmBooking };
});
vi.mock("@/lib/session", () => ({ getToken }));

const { POST } = await import("./route");

const trip = {
  id: 11,
  hotelId: 4,
  roomCategoryId: 3,
  checkInDate: "2030-05-10",
  checkOutDate: "2030-05-12",
  totalGuests: 2,
  bookingAmount: 50000,
  status: "PENDING",
  expiresAt: "2030-01-01T10:10:00Z",
  createdAt: "2030-01-01T10:00:00Z",
  idempotencyKey: "0b1c6f7e-6a4d-4c2b-9a51-2f5d9c1e8a77",
};

function confirm(id = "11") {
  return POST(
    new Request(`http://localhost:3100/api/bookings/${id}/confirm`, {
      method: "POST",
      headers: { "sec-fetch-site": "same-origin" },
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getToken.mockResolvedValue("jwt");
});

describe("POST /api/bookings/[id]/confirm", () => {
  it("confirms with the key read on the server, and never sends the key back", async () => {
    getTrip
      .mockResolvedValueOnce(trip)
      .mockResolvedValueOnce({ ...trip, status: "CONFIRMED", idempotencyKey: undefined });

    const response = await confirm();
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(confirmBooking).toHaveBeenCalledWith("jwt", trip.idempotencyKey);
    expect(text).not.toContain(trip.idempotencyKey);
    expect(JSON.parse(text).data.status).toBe("CONFIRMED");
  });

  it("answers a repeat for an already confirmed booking as a success", async () => {
    getTrip.mockResolvedValue({ ...trip, status: "CONFIRMED", idempotencyKey: undefined });
    const response = await confirm();
    expect(response.status).toBe(200);
    expect(confirmBooking).not.toHaveBeenCalled();
  });

  it("reports an ended hold with 409", async () => {
    getTrip.mockResolvedValue({ ...trip, status: "EXPIRED", idempotencyKey: undefined });
    const response = await confirm();
    expect(response.status).toBe(409);
    expect((await response.json()).message).toMatch(/hold has ended/);
  });

  it("answers 404 for someone else's booking or a bad id", async () => {
    getTrip.mockResolvedValue(null);
    expect((await confirm()).status).toBe(404);
    expect((await confirm("abc")).status).toBe(404);
    expect(confirmBooking).not.toHaveBeenCalled();
  });
});
