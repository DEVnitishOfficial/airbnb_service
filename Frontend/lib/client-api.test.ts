import { afterEach, describe, expect, it, vi } from "vitest";
import { postJson } from "./client-api";

afterEach(() => vi.unstubAllGlobals());

describe("postJson", () => {
  it("returns the data of a good answer", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ success: true, data: { id: 1 } }));
    await expect(postJson("/api/x", {})).resolves.toEqual({ id: 1 });
  });

  it("turns a body that can't be read into an ApiError", async () => {
    vi.stubGlobal("fetch", async () => new Response("{ cut off", { status: 200 }));
    await expect(postJson("/api/x", {})).rejects.toMatchObject({ code: "UNAVAILABLE" });
  });

  it("keeps the gateway's error code", async () => {
    vi.stubGlobal("fetch", async () =>
      Response.json(
        { success: false, message: "No", error: { code: "CONFLICT" } },
        { status: 409 },
      ),
    );
    await expect(postJson("/api/x", {})).rejects.toMatchObject({ status: 409, code: "CONFLICT" });
  });
});
