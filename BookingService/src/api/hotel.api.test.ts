import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({
  serverConfig: {
    INTERNAL_SERVICE_TOKEN: "internal-token-for-tests",
    HOTEL_SERVICE_URL: "http://hotel-service:3001/",
  },
}));
vi.mock("axios", () => ({
  default: { post: vi.fn(async () => ({ data: {} })), put: vi.fn(async () => ({ data: {} })) },
}));

import axios from "axios";
import { getAvailableRooms, updateBookingIdToRoom } from "./hotel.api";

// HotelService rejects calls without the internal token, so every call must carry it
const withToken = { headers: { "X-Internal-Token": "internal-token-for-tests" } };

describe("hotel.api sends the internal token", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("on the availability query", async () => {
    const day = new Date("2027-01-10T00:00:00Z");
    await getAvailableRooms(3, day, day);
    expect(axios.post).toHaveBeenCalledWith(
      "http://hotel-service:3001/api/v1/rooms/available",
      { roomCategoryId: 3, checkInDate: day, checkOutDate: day },
      withToken,
    );
  });

  it("on the room reservation", async () => {
    await updateBookingIdToRoom(11, [1, 2]);
    expect(axios.put).toHaveBeenCalledWith(
      "http://hotel-service:3001/api/v1/rooms/update-booking-ids",
      { roomIds: [1, 2], bookingId: 11 },
      withToken,
    );
  });
});
