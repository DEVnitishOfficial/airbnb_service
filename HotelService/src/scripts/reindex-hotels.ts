// Rebuilds the Elasticsearch hotel index from MySQL, page by page.
// Run with: npm run reindex
import esConfig from "../config/es.config";
import Hotel from "../db/models/hotel";
import sequelize from "../db/models/sequelize";
import { ElasticsearchRepository } from "../repositories/elasticsearch.repository";
import { transformHotelToESDoc } from "../utils/transformers/hotel.transformer";

async function run() {
  await sequelize.authenticate();
  const esRepo = new ElasticsearchRepository();

  const pageSize = esConfig.bulkChunkSize || 500;
  let page = 0;
  while (true) {
    const hotels = await Hotel.findAll({
      where: { deletedAt: null },
      order: [["id", "ASC"]],
      limit: pageSize,
      offset: page * pageSize,
    });
    if (hotels.length === 0) break;

    const docs = hotels.map((h) => transformHotelToESDoc(h));
    console.log(`Indexing chunk ${page} size=${docs.length}`);
    await esRepo.bulkIndex(docs);
    page += 1;
  }
  console.log("Reindexing completed.");
  await sequelize.close();
  process.exit(0);
}

run().catch((err) => {
  console.error("Reindex failed", err);
  process.exit(1);
});
