import { describe, expect, it } from "vitest";
import { DEFAULT_ROOM_CRON, parseRoomCron, parseSearchEngine } from ".";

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

describe("parseRoomCron", () => {
  it("defaults to daily at 02:00, not every minute", () => {
    expect(parseRoomCron(undefined)).toBe("0 2 * * *");
    expect(parseRoomCron(" ")).toBe(DEFAULT_ROOM_CRON);
  });

  it("accepts a valid expression", () => {
    expect(parseRoomCron("*/5 * * * *")).toBe("*/5 * * * *");
  });

  it("refuses an invalid one at startup", () => {
    expect(() => parseRoomCron("every day")).toThrow("ROOM_CRON is not a valid cron expression");
  });
});
