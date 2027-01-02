import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { proxy } from "./proxy";

describe("proxy", () => {
  it("sends a signed-out visitor to sign in, coming back to the same page", () => {
    const response = proxy(new NextRequest("http://localhost:3100/book/11?x=1"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(
      "http://localhost:3100/signin?next=%2Fbook%2F11%3Fx%3D1",
    );
  });

  it("lets a request with a session through", () => {
    const response = proxy(
      new NextRequest("http://localhost:3100/trips", { headers: { cookie: "sw_session=jwt" } }),
    );
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});
