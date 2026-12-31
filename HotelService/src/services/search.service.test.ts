import { describe, expect, it, vi } from "vitest";

vi.mock("../config", () => ({ serverConfig: { SEARCH_ENGINE: "elasticsearch" } }));
vi.mock("../repositories/elasticsearch.repository", () => ({ ElasticsearchRepository: vi.fn() }));
vi.mock("../repositories/hotel.repository", () => ({ HotelRepository: vi.fn() }));

import { SearchService } from "./search.service";

const params = { q: "sea", location: "goa", minRating: 4, page: 2, limit: 10 };

describe("SearchService with SEARCH_ENGINE=mysql", () => {
  it("searches the hotels table and answers in the common shape", async () => {
    const hotelRepo = {
      search: vi.fn(async () => ({
        rows: [{ id: 3, name: "Sea View", address: "1 Beach Rd", location: "Goa", rating: "4.50" }],
        count: 11,
      })),
    };
    const es = { search: vi.fn() };
    const service = new SearchService("mysql", es as never, hotelRepo as never);

    const res = await service.searchHotels(params);

    expect(hotelRepo.search).toHaveBeenCalledWith(params);
    expect(es.search).not.toHaveBeenCalled();
    expect(res).toEqual({
      hotels: [{ id: "3", name: "Sea View", address: "1 Beach Rd", location: "Goa", rating: 4.5 }],
      meta: { page: 2, limit: 10, total: 11, totalPages: 2 },
    });
  });
});

describe("SearchService with SEARCH_ENGINE=elasticsearch", () => {
  it("sends the text, location and rating filters and the page, and answers in the common shape", async () => {
    const es = {
      search: vi.fn(async () => ({
        hits: {
          total: { value: 11 },
          hits: [
            {
              _source: {
                id: "3",
                name: "Sea View",
                address: "1 Beach Rd",
                location: "Goa",
                rating: 4.5,
              },
            },
          ],
        },
      })),
    };
    const hotelRepo = { search: vi.fn() };
    const service = new SearchService("elasticsearch", es as never, hotelRepo as never);

    const res = await service.searchHotels(params);

    expect(hotelRepo.search).not.toHaveBeenCalled();
    expect(es.search).toHaveBeenCalledWith({
      query: {
        bool: {
          must: [
            { multi_match: { query: "sea", fields: ["name^3", "address^2"], fuzziness: "AUTO" } },
          ],
          filter: [
            { match: { location: { query: "goa", fuzziness: "AUTO" } } },
            { range: { rating: { gte: 4 } } },
          ],
        },
      },
      sort: [{ _score: { order: "desc" } }],
      from: 10,
      size: 10,
    });
    expect(res).toEqual({
      hotels: [{ id: "3", name: "Sea View", address: "1 Beach Rd", location: "Goa", rating: 4.5 }],
      meta: { page: 2, limit: 10, total: 11, totalPages: 2 },
    });
  });

  it("matches everything when no text is given", async () => {
    const es = { search: vi.fn(async () => ({ hits: { total: 0, hits: [] } })) };
    await new SearchService("elasticsearch", es as never, {} as never).searchHotels({
      page: 1,
      limit: 20,
    });

    expect(es.search).toHaveBeenCalledWith(
      expect.objectContaining({
        query: { bool: { must: [{ match_all: {} }], filter: [] } },
        from: 0,
      }),
    );
  });
});
