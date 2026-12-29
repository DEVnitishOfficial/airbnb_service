import { beforeEach, describe, expect, it, vi } from "vitest";

// No database: the transaction client is a spy, so the tests check exactly what
// the repository hands to Prisma.
vi.mock("../prisma/client", () => ({ default: {} }));

import {
  checkBookingCreatorAndCurrentUserIsSame,
  confirmPendingBooking,
  getIdemPotencyKeyWithLock,
} from "./booking.repository";

// A valid v4 UUID with no randomness in it, so it is plainly a test value
const key = "00000000-0000-4000-8000-000000000001";
const attacks = ["x' OR '1'='1", "' UNION SELECT * FROM booking -- ", `${key}' OR '1'='1`];

const tx = {
  $queryRaw: vi.fn(),
  idempotencyKey: { findUnique: vi.fn() },
  booking: { updateMany: vi.fn(), findUnique: vi.fn() },
};
const client = tx as never;

beforeEach(() => {
  vi.clearAllMocks();
});

describe("getIdemPotencyKeyWithLock", () => {
  it("sends the key as a bound parameter, never inside the SQL text", async () => {
    tx.$queryRaw.mockResolvedValue([{ idemKey: key, bookingId: 11, finalized: false }]);

    await expect(getIdemPotencyKeyWithLock(client, key)).resolves.toMatchObject({ bookingId: 11 });

    // A tagged template call: (sqlParts, ...values)
    const [sqlParts, ...values] = tx.$queryRaw.mock.calls[0];
    expect(sqlParts.join("?")).not.toContain(key);
    expect(sqlParts.join("?")).toMatch(/WHERE idemKey = \? FOR UPDATE/);
    expect(values).toEqual([key]);
  });

  it("returns null for an unknown key, so the service can answer 404", async () => {
    tx.$queryRaw.mockResolvedValue([]);
    await expect(getIdemPotencyKeyWithLock(client, key)).resolves.toBeNull();
  });

  it.each(attacks)("rejects %s with 400 before any query runs", async (attack) => {
    await expect(getIdemPotencyKeyWithLock(client, attack)).rejects.toMatchObject({
      statusCode: 400,
    });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });
});

describe("checkBookingCreatorAndCurrentUserIsSame", () => {
  it("looks the key up with a typed query, no raw SQL", async () => {
    tx.idempotencyKey.findUnique.mockResolvedValue({ booking: { userId: 7 } });

    await expect(checkBookingCreatorAndCurrentUserIsSame(client, key, "7")).resolves.toBe(true);
    expect(tx.idempotencyKey.findUnique).toHaveBeenCalledWith({
      where: { idemKey: key },
      select: { booking: { select: { userId: true } } },
    });
    expect(tx.$queryRaw).not.toHaveBeenCalled();
  });

  it("returns false for another user", async () => {
    tx.idempotencyKey.findUnique.mockResolvedValue({ booking: { userId: 7 } });
    await expect(checkBookingCreatorAndCurrentUserIsSame(client, key, "8")).resolves.toBe(false);
  });

  it("answers 404 for an unknown key", async () => {
    tx.idempotencyKey.findUnique.mockResolvedValue(null);
    await expect(checkBookingCreatorAndCurrentUserIsSame(client, key, "7")).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it.each(attacks)("rejects %s with 400 before any query runs", async (attack) => {
    await expect(
      checkBookingCreatorAndCurrentUserIsSame(client, attack, "7"),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(tx.idempotencyKey.findUnique).not.toHaveBeenCalled();
  });
});

describe("confirmPendingBooking", () => {
  const now = new Date("2027-01-10T10:00:00Z");

  it("confirms only a PENDING booking that has not expired, in one UPDATE", async () => {
    tx.booking.updateMany.mockResolvedValue({ count: 1 });
    tx.booking.findUnique.mockResolvedValue({ id: 11, status: "CONFIRMED" });

    await expect(confirmPendingBooking(client, 11, now)).resolves.toEqual({
      id: 11,
      status: "CONFIRMED",
    });
    expect(tx.booking.updateMany).toHaveBeenCalledWith({
      where: { id: 11, status: "PENDING", expiredAt: { gt: now } },
      data: { status: "CONFIRMED" },
    });
  });

  it("returns null when no row matched (expired, cancelled or already confirmed)", async () => {
    tx.booking.updateMany.mockResolvedValue({ count: 0 });

    await expect(confirmPendingBooking(client, 11, now)).resolves.toBeNull();
    expect(tx.booking.findUnique).not.toHaveBeenCalled();
  });
});
