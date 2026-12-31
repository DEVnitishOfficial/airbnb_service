import { describe, expect, it } from "vitest";
import { parseSearchEngine } from ".";

describe("parseSearchEngine", () => {
  it("defaults to elasticsearch", () => {
    expect(parseSearchEngine(undefined)).toBe("elasticsearch");
    expect(parseSearchEngine("")).toBe("elasticsearch");
  });

  it("accepts the two engines", () => {
    expect(parseSearchEngine("mysql")).toBe("mysql");
    expect(parseSearchEngine(" elasticsearch ")).toBe("elasticsearch");
  });

  it("refuses anything else rather than guess", () => {
    expect(() => parseSearchEngine("postgres")).toThrow(/SEARCH_ENGINE/);
  });
});
