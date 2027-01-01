import esConfig from "../config/es.config";
import { esClient } from "../lib/elasticsearch.client";
import logger from "../config/logger.config";

const INDEX = esConfig.index;

logger.debug("request came for indexing");

export class ElasticsearchRepository {
  async indexHotel(doc: Record<string, any>) {
    logger.debug("Indexing hotel document", { doc });
    return esClient.index({
      index: INDEX,
      id: String(doc.id),
      body: doc,
    });
  }

  async updateHotel(id: string | number, partial: Record<string, any>) {
    return esClient.update({
      index: INDEX,
      id: String(id),
      body: { doc: partial, doc_as_upsert: true },
    } as any);
  }

  async deleteHotel(id: string | number) {
    logger.debug(`Deleting hotel document with id: ${id}`);
    return esClient
      .delete({
        index: INDEX,
        id: String(id),
      })
      .catch((err) => {
        // ignore not_found
        if (err?.meta?.statusCode !== 404) throw err;
      });
  }

  async bulkIndex(docs: Record<string, any>[]) {
    if (!docs.length) return null;
    const body = docs.flatMap((d) => [{ index: { _index: INDEX, _id: String(d.id) } }, d]);
    return esClient.bulk({ refresh: false, body });
  }

  async search<T = unknown>(body: Record<string, unknown>) {
    logger.debug("Searching hotels with body", { body });
    return esClient.search<T>({ index: INDEX, body });
  }
}
