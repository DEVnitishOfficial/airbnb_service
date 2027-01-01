// Rebuilds the Elasticsearch hotel index from MySQL into a new index and swaps
// the alias to it. HotelService does this at every start in Elasticsearch mode;
// run it by hand to repair the index without a restart.
// Run with: npm run reindex
import sequelize from "../db/models/sequelize";
import { rebuildHotelIndexFromMySQL } from "../search/rebuildFromMySQL";

async function run() {
  await sequelize.authenticate();
  const { index, indexed } = await rebuildHotelIndexFromMySQL();
  console.log(`Reindexing completed: ${indexed} hotels in ${index}.`);
  await sequelize.close();
  process.exit(0);
}

run().catch((err) => {
  console.error("Reindex failed", err);
  process.exit(1);
});
