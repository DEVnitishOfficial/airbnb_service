import type { Client } from "@elastic/elasticsearch";
import esConfig from "../config/es.config";
import Hotel from "../db/models/hotel";
import { esClient } from "../lib/elasticsearch.client";
import { transformHotelToESDoc } from "../utils/transformers/hotel.transformer";
import { IndexAdmin, rebuildHotelIndex } from "./hotelIndex";

/** IndexAdmin on the real Elasticsearch client. */
export function esIndexAdmin(client: Client): IndexAdmin {
  return {
    async createIndex(index, definition) {
      await client.indices.create({ index, ...definition } as Parameters<
        Client["indices"]["create"]
      >[0]);
    },
    async bulkIndex(index, docs) {
      const res = await client.bulk({
        operations: docs.flatMap((doc) => [{ index: { _index: index, _id: String(doc.id) } }, doc]),
      });
      if (!res.errors) return null;
      const error = res.items.find((item) => item.index?.error)?.index?.error;
      return error?.reason ?? error?.type ?? "unknown error";
    },
    async refresh(index) {
      await client.indices.refresh({ index });
    },
    async aliasTargets(alias) {
      if (!(await client.indices.existsAlias({ name: alias }))) return null;
      return Object.keys(await client.indices.getAlias({ name: alias }));
    },
    indexExists: (name) => client.indices.exists({ index: name }),
    async updateAliases(actions) {
      await client.indices.updateAliases({ actions });
    },
    async deleteIndices(names) {
      await client.indices.delete({ index: names });
    },
  };
}

/** Rebuilds the hotel search index from the live (not deleted) hotels in MySQL. */
export function rebuildHotelIndexFromMySQL() {
  return rebuildHotelIndex(
    esIndexAdmin(esClient),
    esConfig.index,
    async (page, pageSize) => {
      // Hotel is paranoid: soft-deleted hotels are left out
      const hotels = await Hotel.findAll({
        order: [["id", "ASC"]],
        limit: pageSize,
        offset: page * pageSize,
      });
      return hotels.map((hotel) => transformHotelToESDoc(hotel));
    },
    esConfig.bulkChunkSize || 500,
  );
}
