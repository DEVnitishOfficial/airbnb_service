import { describe, expect, it } from "vitest";
import { AliasAction, IndexAdmin, rebuildHotelIndex } from "./hotelIndex";

/** An in-memory cluster: plain indices with their docs, and aliases. */
function fakeCluster(setup: { indices?: string[]; aliases?: Record<string, string[]> } = {}) {
  const indices = new Map<string, Record<string, unknown>[]>(
    (setup.indices ?? []).map((name) => [name, []]),
  );
  const aliases = new Map<string, string[]>(Object.entries(setup.aliases ?? {}));
  const mappings = new Map<string, unknown>();
  let failBulk: string | null = null;

  const admin: IndexAdmin = {
    async createIndex(index, definition) {
      indices.set(index, []);
      mappings.set(index, definition.mappings.properties);
    },
    async bulkIndex(index, docs) {
      if (failBulk) return failBulk;
      indices.get(index)!.push(...docs);
      return null;
    },
    async refresh() {},
    async aliasTargets(alias) {
      return aliases.get(alias) ?? null;
    },
    async indexExists(name) {
      return indices.has(name);
    },
    async updateAliases(actions: AliasAction[]) {
      // Atomic, as in Elasticsearch: the request sees the state after all of its removals
      const ordered = [...actions].sort((a, b) => Number("add" in a) - Number("add" in b));
      for (const action of ordered) {
        if ("add" in action) {
          const { index, alias } = action.add;
          if (indices.has(alias)) throw new Error("an index already has the alias's name");
          aliases.set(alias, [...(aliases.get(alias) ?? []), index]);
        } else if ("remove" in action) {
          const { index, alias } = action.remove;
          aliases.set(
            alias,
            (aliases.get(alias) ?? []).filter((i) => i !== index),
          );
        } else {
          indices.delete(action.remove_index.index);
        }
      }
    },
    async deleteIndices(names) {
      names.forEach((name) => indices.delete(name));
    },
  };
  const searchable = (alias: string) => (aliases.get(alias) ?? []).flatMap((i) => indices.get(i)!);
  return {
    admin,
    indices,
    aliases,
    mappings,
    searchable,
    failNextBulk: (r: string) => (failBulk = r),
  };
}

const pages =
  (...docPages: Record<string, unknown>[][]) =>
  async (page: number) =>
    docPages[page] ?? [];

describe("rebuildHotelIndex", () => {
  it("builds a new index and points the alias at it, replacing the old one", async () => {
    const cluster = fakeCluster({ indices: ["hotels_1"], aliases: { hotels: ["hotels_1"] } });
    cluster.indices.set("hotels_1", [{ id: "9", name: "Deleted while search ran on MySQL" }]);

    const result = await rebuildHotelIndex(
      cluster.admin,
      "hotels",
      pages([{ id: "1", rating: 4.5 }], [{ id: "2", rating: null }]),
      1,
      () => 2,
    );

    expect(result).toEqual({ index: "hotels_2", indexed: 2 });
    expect(cluster.searchable("hotels")).toEqual([
      { id: "1", rating: 4.5 },
      { id: "2", rating: null },
    ]);
    expect(cluster.indices.has("hotels_1")).toBe(false);
  });

  it("maps rating as float, so a first rating of 5 cannot make it a whole-number field", async () => {
    const cluster = fakeCluster();
    await rebuildHotelIndex(cluster.admin, "hotels", pages([{ id: "1", rating: 5 }]), 500, () => 3);
    expect(cluster.mappings.get("hotels_3")).toMatchObject({ rating: { type: "float" } });
  });

  it("replaces a plain index that holds the alias's name", async () => {
    const cluster = fakeCluster({ indices: ["hotels"] });
    await rebuildHotelIndex(cluster.admin, "hotels", pages([{ id: "1" }]), 500, () => 4);
    expect(cluster.indices.has("hotels")).toBe(false);
    expect(cluster.aliases.get("hotels")).toEqual(["hotels_4"]);
  });

  it("keeps the live index and drops the new one when indexing fails", async () => {
    const cluster = fakeCluster({ indices: ["hotels_1"], aliases: { hotels: ["hotels_1"] } });
    cluster.failNextBulk("mapper_parsing_exception");

    await expect(
      rebuildHotelIndex(cluster.admin, "hotels", pages([{ id: "1" }]), 500, () => 5),
    ).rejects.toThrow("bulk indexing failed: mapper_parsing_exception");
    expect(cluster.aliases.get("hotels")).toEqual(["hotels_1"]);
    expect(cluster.indices.has("hotels_5")).toBe(false);
  });
});
