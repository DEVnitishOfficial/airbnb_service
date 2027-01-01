import { describe, expect, it } from "vitest";
import { isSameOrigin } from "./route";

const post = (headers: Record<string, string>) =>
  new Request("http://localhost:3100/api/auth/signin", { method: "POST", headers });

describe("isSameOrigin", () => {
  it("trusts the browser's Sec-Fetch-Site", () => {
    expect(isSameOrigin(post({ "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(
      isSameOrigin(post({ "sec-fetch-site": "cross-site", origin: "http://localhost:3100" })),
    ).toBe(false);
    expect(isSameOrigin(post({ "sec-fetch-site": "same-site" }))).toBe(false);
  });

  it("falls back to comparing Origin with the host", () => {
    expect(isSameOrigin(post({ origin: "http://localhost:3100", host: "localhost:3100" }))).toBe(
      true,
    );
    expect(isSameOrigin(post({ origin: "https://evil.example", host: "localhost:3100" }))).toBe(
      false,
    );
    expect(isSameOrigin(post({ origin: "null", host: "localhost:3100" }))).toBe(false);
  });

  it("refuses a request that says nothing about where it came from", () => {
    expect(isSameOrigin(post({ host: "localhost:3100" }))).toBe(false);
  });
});
