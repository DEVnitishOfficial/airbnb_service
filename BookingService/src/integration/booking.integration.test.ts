import http from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

// The booking flow end to end, against a real MySQL (with the migrations
// applied) and a real Redis, so the row locks, unique keys and Redlock locks
// are the real ones. HotelService is a small fake below that keeps per-night
// room counts the way HotelService does.
//
// Runs only when both are given, e.g.:
//   BOOKING_TEST_DATABASE_URL=mysql://root:test@127.0.0.1:3306/booking_test
//   BOOKING_TEST_REDIS_URL=redis://127.0.0.1:6379
// The database must already be migrated (npx prisma migrate deploy). Its
// bookings are deleted before each test.
const DATABASE_URL = process.env.BOOKING_TEST_DATABASE_URL;
const REDIS_URL = process.env.BOOKING_TEST_REDIS_URL;

type Night = { id: number; roomCategoryId: number; date: string; price: string; available: number };

/** HotelService's room endpoints over in-memory nights. */
class FakeHotel {
  nights: Night[] = [];
  holds = new Map<number, number[]>();
  server = http.createServer((req, res) => this.handle(req, res));

  reset(nights: Night[]) {
    this.nights = nights;
    this.holds.clear();
  }

  available(id: number) {
    return this.nights.find((n) => n.id === id)?.available;
  }

  private handle(req: http.IncomingMessage, res: http.ServerResponse) {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = raw ? JSON.parse(raw) : {};
      const send = (status: number, payload: object) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(payload));
      };
      if (req.method === "POST" && req.url === "/api/v1/rooms/available") {
        // HotelService's range includes the check-out day
        const from = String(body.checkInDate).slice(0, 10);
        const to = String(body.checkOutDate).slice(0, 10);
        const data = this.nights
          .filter((n) => n.roomCategoryId === body.roomCategoryId)
          .filter((n) => n.date >= from && n.date <= to && n.available > 0)
          .map((n) => ({
            id: n.id,
            roomCategoryId: n.roomCategoryId,
            dateOfAvailability: n.date,
            price: n.price,
          }));
        return send(200, { success: true, data });
      }
      if (req.method === "PUT" && req.url === "/api/v1/rooms/update-booking-ids") {
        // All or nothing, like HotelService's transaction
        const nights = (body.roomIds as number[]).map((id) => this.nights.find((n) => n.id === id));
        if (nights.some((n) => !n || n.available === 0)) {
          return send(409, { success: false, message: "Room already booked" });
        }
        nights.forEach((n) => n!.available--);
        this.holds.set(body.bookingId, body.roomIds);
        return send(200, { success: true, data: body.roomIds });
      }
      if (req.method === "POST" && req.url === "/api/v1/rooms/release") {
        for (const id of this.holds.get(body.bookingId) ?? []) {
          this.nights.find((n) => n.id === id)!.available++;
        }
        this.holds.delete(body.bookingId);
        return send(200, { success: true });
      }
      send(404, { success: false, message: "not found" });
    });
  }
}

describe.skipIf(!DATABASE_URL || !REDIS_URL)("booking flow against MySQL and Redis", () => {
  const hotel = new FakeHotel();
  // Loaded after the environment is set: the modules read it when imported
  let bookings: typeof import("../services/booking.service");
  let cleanup: typeof import("../cron/bookingCleanup.cron");
  let prisma: typeof import("../prisma/client").default;
  let closeAll: () => Promise<void>;

  beforeAll(async () => {
    await new Promise<void>((resolve) => hotel.server.listen(0, "127.0.0.1", resolve));
    const { port } = hotel.server.address() as AddressInfo;
    process.env.DATABASE_URL = DATABASE_URL;
    process.env.REDIS_SERVER_URL = REDIS_URL;
    process.env.HOTEL_SERVICE_URL = `http://127.0.0.1:${port}`;
    process.env.INTERNAL_SERVICE_TOKEN = "integration-test-internal-token-0123456789";

    bookings = await import("../services/booking.service");
    cleanup = await import("../cron/bookingCleanup.cron");
    prisma = (await import("../prisma/client")).default;
    const { getRedisConnObject } = await import("../config/redis.config");
    const { mailerQueue } = await import("../queues/email.queue");
    closeAll = async () => {
      await cleanup.stopBookingCleanupCronJob();
      await mailerQueue.close();
      await getRedisConnObject().quit();
      await prisma.$disconnect();
      await new Promise((resolve) => hotel.server.close(resolve));
    };
  });

  afterAll(async () => {
    await closeAll?.();
  });

  // Two nights, 2027-05-10 and 2027-05-11, with `count` rooms each
  const stay = { checkInDate: "2027-05-10", checkOutDate: "2027-05-12" };
  const openNights = (count: number) =>
    hotel.reset([
      { id: 1, roomCategoryId: 3, date: "2027-05-10", price: "2500.00", available: count },
      { id: 2, roomCategoryId: 3, date: "2027-05-11", price: "3000.00", available: count },
      { id: 3, roomCategoryId: 3, date: "2027-05-12", price: "3000.00", available: count },
    ]);

  const book = (userId: number) =>
    bookings.createBookingService({
      userId,
      contactEmail: null,
      hotelId: 4,
      roomCategoryId: 3,
      totalGuests: 2,
      checkInDate: stay.checkInDate as unknown as Date,
      checkOutDate: stay.checkOutDate as unknown as Date,
    });

  beforeEach(async () => {
    await prisma.payment.deleteMany();
    await prisma.idempotencyKey.deleteMany();
    await prisma.booking.deleteMany();
    openNights(1);
  });

  it("creates a pending booking that holds the stay's nights, then confirms it", async () => {
    const { bookingId, idempotencyKey } = await book(7);

    const pending = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(pending).toMatchObject({ status: "PENDING", userId: 7, bookingAmount: 550000 });
    // The check-out night is not part of the stay
    expect([hotel.available(1), hotel.available(2), hotel.available(3)]).toEqual([0, 0, 1]);

    const confirmed = await bookings.confirmBookingService(idempotencyKey, "7");
    expect(confirmed).toMatchObject({ id: bookingId, status: "CONFIRMED" });
    const key = await prisma.idempotencyKey.findUniqueOrThrow({
      where: { idemKey: idempotencyKey },
    });
    expect(key.finalized).toBe(true);
  });

  it("lets only the owner confirm", async () => {
    const { idempotencyKey } = await book(7);

    await expect(bookings.confirmBookingService(idempotencyKey, "8")).rejects.toMatchObject({
      statusCode: 403,
    });
    await expect(bookings.confirmBookingService(idempotencyKey, "7")).resolves.toMatchObject({
      status: "CONFIRMED",
    });
  });

  it("confirms once when the same confirmation arrives twice at the same moment", async () => {
    const { bookingId, idempotencyKey } = await book(7);

    // The key's row lock orders the two: the second sees it finalized and
    // answers with the same confirmed booking, as a repeat does
    const results = await Promise.all([
      bookings.confirmBookingService(idempotencyKey, "7"),
      bookings.confirmBookingService(idempotencyKey, "7"),
    ]);

    for (const confirmed of results) {
      expect(confirmed).toMatchObject({ id: bookingId, status: "CONFIRMED" });
    }
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.status).toBe("CONFIRMED");
  });

  it("cancels a confirmed stay and gives its nights back", async () => {
    const trips = await import("../services/trips.service");
    const { bookingId, idempotencyKey } = await book(7);
    await bookings.confirmBookingService(idempotencyKey, "7");

    await expect(trips.cancelTripService(8, bookingId)).rejects.toMatchObject({ statusCode: 404 });
    await expect(trips.cancelTripService(7, bookingId)).resolves.toMatchObject({
      status: "CANCELLED",
    });

    expect([hotel.available(1), hotel.available(2)]).toEqual([1, 1]);
    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.releaseAt).not.toBeNull();
  });

  it("won't cancel a hold whose rooms were never confirmed held", async () => {
    const trips = await import("../services/trips.service");
    // What a reservation whose room assignment failed, or is still running, leaves:
    // a live PENDING booking without its key
    const booking = await prisma.booking.create({
      data: {
        userId: 7,
        hotelId: 4,
        roomCategoryId: 3,
        totalGuests: 2,
        bookingAmount: 550000,
        checkInDate: new Date("2027-05-10T00:00:00Z"),
        checkOutDate: new Date("2027-05-12T00:00:00Z"),
        expiredAt: new Date(Date.now() + 10 * 60 * 1000),
      },
    });

    await expect(trips.cancelTripService(7, booking.id)).rejects.toMatchObject({
      statusCode: 409,
    });
    const after = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    expect(after).toMatchObject({ status: "PENDING", releaseAt: null });
  });

  it("sells the last room once when several guests book it at the same moment", async () => {
    const guests = [11, 12, 13, 14, 15];

    const results = await Promise.allSettled(guests.map((userId) => book(userId)));

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    for (const r of results) {
      if (r.status === "rejected") {
        // Lost the lock, lost the hold, or found the nights already gone
        expect([404, 409]).toContain(r.reason.statusCode);
      }
    }
    expect([hotel.available(1), hotel.available(2)]).toEqual([0, 0]);
    const live = await prisma.booking.count({
      where: { status: { in: ["PENDING", "CONFIRMED"] } },
    });
    expect(live).toBe(1);
  });

  it("expires an unconfirmed booking, frees its nights, and refuses to confirm it", async () => {
    const { bookingId, idempotencyKey } = await book(7);
    await prisma.booking.update({
      where: { id: bookingId },
      data: { expiredAt: new Date(Date.now() - 60_000) },
    });

    await cleanup.releaseExpiredBookings();

    const expired = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(expired.status).toBe("EXPIRED");
    expect(expired.releaseAt).not.toBeNull();
    expect([hotel.available(1), hotel.available(2)]).toEqual([1, 1]);
    await expect(bookings.confirmBookingService(idempotencyKey, "7")).rejects.toMatchObject({
      statusCode: 409,
    });

    // The nights can be booked again
    await expect(book(8)).resolves.toMatchObject({ bookingId: expect.any(Number) });
  });

  it("never expires a booking the guest confirmed in time", async () => {
    const { bookingId, idempotencyKey } = await book(7);
    await bookings.confirmBookingService(idempotencyKey, "7");
    await prisma.booking.update({
      where: { id: bookingId },
      data: { expiredAt: new Date(Date.now() - 60_000) },
    });

    await cleanup.releaseExpiredBookings();

    const booking = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId } });
    expect(booking.status).toBe("CONFIRMED");
    expect([hotel.available(1), hotel.available(2)]).toEqual([0, 0]);
  });
});
