import { serverConfig } from "../config";
import { ElasticsearchRepository } from "../repositories/elasticsearch.repository";
import { HotelRepository } from "../repositories/hotel.repository";

export type SearchHotelsParams = {
  q?: string; // matched against name and address
  location?: string;
  minRating?: number;
  page: number; // from 1
  limit: number;
};

export type SearchHotelsResult = {
  hotels: Array<{
    id: string;
    name: string;
    address: string;
    location: string;
    rating: number | null;
  }>;
  meta: { page: number; limit: number; total: number; totalPages: number };
};

/**
 * Hotel search, served by Elasticsearch (fuzzy, ranked by relevance) or by
 * MySQL (substring match, ranked by rating) as SEARCH_ENGINE says. Both take
 * the same query and answer in the same shape, so clients cannot tell.
 */
export class SearchService {
  constructor(
    private engine = serverConfig.SEARCH_ENGINE,
    private esRepo = new ElasticsearchRepository(),
    private hotelRepo = new HotelRepository(),
  ) {}

  async searchHotels(params: SearchHotelsParams): Promise<SearchHotelsResult> {
    const { hotels, total } =
      this.engine === "mysql" ? await this.searchMySQL(params) : await this.searchES(params);
    const { page, limit } = params;
    return { hotels, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }

  private async searchMySQL(params: SearchHotelsParams) {
    const { rows, count } = await this.hotelRepo.search(params);
    const hotels = rows.map((h) => ({
      id: String(h.id),
      name: h.name,
      address: h.address,
      location: h.location,
      rating: h.rating == null ? null : Number(h.rating),
    }));
    return { hotels, total: count };
  }

  private async searchES({ q, location, minRating, page, limit }: SearchHotelsParams) {
    const must: object[] = [];
    const filter: object[] = [];

    if (q) {
      must.push({
        multi_match: { query: q, fields: ["name^3", "address^2"], fuzziness: "AUTO" },
      });
    } else {
      must.push({ match_all: {} });
    }
    if (location) {
      filter.push({ match: { location: { query: location, fuzziness: "AUTO" } } });
    }
    if (minRating !== undefined) {
      filter.push({ range: { rating: { gte: minRating } } });
    }

    const res = await this.esRepo.search<Record<string, unknown>>({
      query: { bool: { must, filter } },
      sort: [{ _score: { order: "desc" } }],
      from: (page - 1) * limit,
      size: limit,
    });

    const hotels = res.hits.hits
      .map((hit) => hit._source ?? {})
      .map((source) => ({
        id: String(source.id),
        name: String(source.name),
        address: String(source.address),
        location: String(source.location),
        rating: source.rating == null ? null : Number(source.rating),
      }));
    const total =
      typeof res.hits.total === "number" ? res.hits.total : (res.hits.total?.value ?? 0);
    return { hotels, total };
  }
}
