import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";

// The search the guest is composing. The URL holds a submitted search (so a
// results page can be shared and the back button works); this store holds the
// draft, so the fields survive moving between pages. Kept for the tab only.

export type SearchDraft = {
  where: string;
  checkIn: string;
  checkOut: string;
  guests: number;
};

type SearchDraftStore = SearchDraft & {
  set: (patch: Partial<SearchDraft>) => void;
  reset: () => void;
};

const empty: SearchDraft = { where: "", checkIn: "", checkOut: "", guests: 2 };

/** A whole draft from a submitted search: a field the URL leaves out is empty. */
export function draftFrom(search: Partial<SearchDraft>): SearchDraft {
  return {
    where: search.where ?? empty.where,
    checkIn: search.checkIn ?? empty.checkIn,
    checkOut: search.checkOut ?? empty.checkOut,
    guests: search.guests ?? empty.guests,
  };
}

export const useSearchDraft = create<SearchDraftStore>()(
  persist(
    (set) => ({
      ...empty,
      set: (patch) => set(patch),
      reset: () => set(empty),
    }),
    {
      name: "staywise-search",
      storage: createJSONStorage(() => sessionStorage),
      skipHydration: true,
    },
  ),
);

/** The results URL for a search, with only the filled fields. */
export function searchHref(draft: Partial<SearchDraft>): string {
  const params = new URLSearchParams();
  if (draft.where?.trim()) params.set("q", draft.where.trim());
  if (draft.checkIn) params.set("checkIn", draft.checkIn);
  if (draft.checkOut) params.set("checkOut", draft.checkOut);
  if (draft.guests && draft.guests !== empty.guests) params.set("guests", String(draft.guests));
  const query = params.toString();
  return query ? `/search?${query}` : "/search";
}
