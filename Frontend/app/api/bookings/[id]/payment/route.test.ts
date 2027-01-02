import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/errors";

const startPayment = vi.fn();
const getToken = vi.fn();
vi.mock("@/lib/api/bookings", () => ({ startPayment }));
vi.mock("@/lib/session", () => ({ getToken }));

const { POST } = await import("./route");

function start(id = "11", site = "same-origin") {
  return POST(
    new Request(`http://localhost:3100/api/bookings/${id}/payment`, {
      method: "POST",
      headers: { "sec-fetch-site": site },
    }),
    { params: Promise.resolve({ id }) },
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  getToken.mockResolvedValue("jwt");
});

describe("POST /api/bookings/[id]/payment", () => {
  it("hands the browser the client secret it needs to pay, and keeps it out of caches", async () => {
    startPayment.mockResolvedValue({
      status: "open",
      clientSecret: "pi_1_secret_x",
      amount: 50000,
      currency: "gbp",
    });

    const response = await start();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(startPayment).toHaveBeenCalledWith("jwt", 11);
    expect((await response.json()).data.clientSecret).toBe("pi_1_secret_x");
  });

  it("refuses a cross-site request", async () => {
    expect((await start("11", "cross-site")).status).toBe(403);
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("asks a signed-out visitor to sign in", async () => {
    getToken.mockResolvedValue(null);
    expect((await start()).status).toBe(401);
  });

  it("answers 404 for an id no booking could have", async () => {
    expect((await start("abc")).status).toBe(404);
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("passes on why a hold can't be paid for", async () => {
    startPayment.mockRejectedValue(new ApiError(409, "CONFLICT", "This hold has ended"));
    const response = await start();
    expect(response.status).toBe(409);
    expect((await response.json()).message).toBe("This hold has ended");
  });
});
