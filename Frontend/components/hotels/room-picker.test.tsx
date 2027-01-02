import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => "/hotels/1",
}));
vi.stubGlobal(
  "fetch",
  vi.fn(async () => Response.json({ success: true, data: [] })),
);

const { RoomPicker } = await import("./room-picker");

const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const wrap = (ui: ReactNode) => <QueryClientProvider client={client}>{ui}</QueryClientProvider>;

describe("RoomPicker", () => {
  it("adopts new dates from the URL while it stays mounted", () => {
    const { rerender } = render(
      wrap(
        <RoomPicker
          rooms={[]}
          signedIn={false}
          initialStay={{ checkIn: "2030-05-10", checkOut: "2030-05-12" }}
        />,
      ),
    );
    expect(screen.getByLabelText("Check in")).toHaveValue("2030-05-10");

    // Back on the same hotel from search, with June dates in the URL
    rerender(
      wrap(
        <RoomPicker
          rooms={[]}
          signedIn={false}
          initialStay={{ checkIn: "2030-06-01", checkOut: "2030-06-04" }}
        />,
      ),
    );
    expect(screen.getByLabelText("Check in")).toHaveValue("2030-06-01");
    expect(screen.getByLabelText("Check out")).toHaveValue("2030-06-04");
  });
});
