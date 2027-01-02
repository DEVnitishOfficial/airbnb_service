import { beforeEach, describe, expect, it, vi } from "vitest";

const syncPayment = vi.fn();
const getToken = vi.fn();
vi.mock("@/lib/api/bookings", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/bookings")>("@/lib/api/bookings");
  return { publicTrip: actual.publicTrip, syncPayment };
});
vi.mock("@/lib/session", () => ({ getToken }));

const { POST } = await import("./route");

const sync = (site = "same-origin") =>
  POST(
    new Request("http://localhost:3100/api/bookings/11/payment/sync", {
      method: "POST",
      headers: { "sec-fetch-site": site },
    }),
    { params: Promise.resolve({ id: "11" }) },
  );

beforeEach(() => {
  vi.clearAllMocks();
  getToken.mockResolvedValue("jwt");
});

describe("POST /api/bookings/[id]/payment/sync", () => {
  it("answers with the booking as Stripe left it, without the confirm key", async () => {
    syncPayment.mockResolvedValue({
      id: 11,
      status: "CONFIRMED",
      payment: { status: "SUCCEEDED", amount: 50000, currency: "gbp" },
      idempotencyKey: "never-to-the-browser",
    });

    const response = await sync();
    const text = await response.text();

    expect(response.status).toBe(200);
    expect(syncPayment).toHaveBeenCalledWith("jwt", 11);
    expect(text).not.toContain("never-to-the-browser");
    expect(JSON.parse(text).data.payment.status).toBe("SUCCEEDED");
  });

  it("refuses a cross-site request", async () => {
    expect((await sync("cross-site")).status).toBe(403);
    expect(syncPayment).not.toHaveBeenCalled();
  });
});
