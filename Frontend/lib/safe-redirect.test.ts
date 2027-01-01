import { describe, expect, it } from "vitest";
import { safeNext } from "./safe-redirect";

describe("safeNext", () => {
  it("keeps same-site paths with their query", () => {
    expect(safeNext("/hotels/4?checkIn=2027-09-12&checkOut=2027-09-15")).toBe(
      "/hotels/4?checkIn=2027-09-12&checkOut=2027-09-15",
    );
  });

  it.each([
    "https://evil.example/",
    "//evil.example",
    "/\\evil.example",
    "javascript:alert(1)",
    "hotels/4",
    "/\nSet-Cookie: x",
    "",
    undefined,
    ["/a", "/b"],
  ])("refuses %j", (next) => {
    expect(safeNext(next)).toBe("/");
  });
});
