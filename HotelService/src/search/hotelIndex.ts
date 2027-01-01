import { HOTEL_INDEX_DEFINITION } from "./hotelIndexDefinition";

/** One page of search documents for live hotels, or an empty array when done. */
export type LoadHotelDocs = (page: number, pageSize: number) => Promise<Record<string, unknown>[]>;

export type AliasAction =
  | { add: { index: string; alias: string } }
  | { remove: { index: string; alias: string } }
  | { remove_index: { index: string } };

/** The index operations the rebuild needs; esIndexAdmin implements them on the real client. */
export interface IndexAdmin {
  createIndex(index: string, definition: typeof HOTEL_INDEX_DEFINITION): Promise<void>;
  /** Indexes the docs; resolves with the first item's error reason, if any failed. */
  bulkIndex(index: string, docs: Record<string, unknown>[]): Promise<string | null>;
  refresh(index: string): Promise<void>;
  /** The indices the alias points at, or null when no alias has that name. */
  aliasTargets(alias: string): Promise<string[] | null>;
  indexExists(name: string): Promise<boolean>;
  updateAliases(actions: AliasAction[]): Promise<void>;
  deleteIndices(names: string[]): Promise<void>;
}

/**
 * Builds a new hotel index from MySQL and points the alias at it in one step.
 *
 * Searches read the alias, so they keep using the old index until the swap and
 * never see a half-built one. A rebuild is the only way to:
 *  - change a field's type (Elasticsearch cannot change an existing mapping);
 *  - drop hotels deleted while SEARCH_ENGINE=mysql queued no index jobs;
 *  - fill fields older documents lack, such as rating.
 *
 * The first run also replaces a plain index named like the alias (how the
 * index was created before the alias existed).
 */
export async function rebuildHotelIndex(
  es: IndexAdmin,
  alias: string,
  loadDocs: LoadHotelDocs,
  pageSize = 500,
  now: () => number = Date.now,
): Promise<{ index: string; indexed: number }> {
  const index = `${alias}_${now()}`;
  await es.createIndex(index, HOTEL_INDEX_DEFINITION);

  let indexed = 0;
  try {
    for (let page = 0; ; page += 1) {
      const docs = await loadDocs(page, pageSize);
      if (docs.length === 0) break;
      const failure = await es.bulkIndex(index, docs);
      if (failure !== null) {
        throw new Error(`bulk indexing failed: ${failure}`);
      }
      indexed += docs.length;
    }
    await es.refresh(index);
    await pointAliasAt(es, alias, index);
  } catch (error) {
    // Leave the live index alone; drop only the one this run built
    await es.deleteIndices([index]).catch(() => undefined);
    throw error;
  }
  return { index, indexed };
}

async function pointAliasAt(es: IndexAdmin, alias: string, index: string) {
  const old = await es.aliasTargets(alias);
  if (old !== null) {
    await es.updateAliases([
      ...old.map((name) => ({ remove: { index: name, alias } })),
      { add: { index, alias } },
    ]);
    if (old.length > 0) {
      await es.deleteIndices(old);
    }
    return;
  }
  if (await es.indexExists(alias)) {
    // A plain index holds the name: remove it and add the alias atomically
    await es.updateAliases([{ add: { index, alias } }, { remove_index: { index: alias } }]);
    return;
  }
  await es.updateAliases([{ add: { index, alias } }]);
}
