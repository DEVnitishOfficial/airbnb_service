import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const { SearchBar } = await import("./search-bar");
const { useSearchDraft, searchHref } = await import("@/stores/search-draft");

beforeEach(() => {
  push.mockReset();
  useSearchDraft.getState().reset();
});

describe("SearchBar", () => {
  it("goes to the results page with the search in the URL", async () => {
    const user = userEvent.setup();
    render(<SearchBar />);

    await user.type(screen.getByLabelText("Where"), "Brighton");
    await user.selectOptions(screen.getByLabelText("Guests"), "3");
    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(push).toHaveBeenCalledWith("/search?q=Brighton&guests=3");
  });

  it("says what is wrong with the dates instead of searching", async () => {
    const user = userEvent.setup();
    render(<SearchBar />);
    useSearchDraft.getState().set({ checkIn: "2030-05-10", checkOut: "" });

    await user.click(screen.getByRole("button", { name: "Search" }));

    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Add both dates, or leave both empty.");
  });

  it("labels every field for assistive technology", () => {
    render(<SearchBar />);
    for (const name of ["Where", "Check in", "Check out", "Guests"]) {
      expect(screen.getByLabelText(name)).toBeInTheDocument();
    }
    expect(screen.getByRole("search", { name: "Search stays" })).toBeInTheDocument();
  });
});

describe("searchHref", () => {
  it("keeps only filled fields", () => {
    expect(searchHref({ where: "  ", guests: 2 })).toBe("/search");
    expect(
      searchHref({ where: "Lisbon", checkIn: "2030-05-10", checkOut: "2030-05-12", guests: 2 }),
    ).toBe("/search?q=Lisbon&checkIn=2030-05-10&checkOut=2030-05-12");
  });
});
