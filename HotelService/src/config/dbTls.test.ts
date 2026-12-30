import { describe, expect, it } from "vitest";
import { dbTlsOptions } from "./dbTls";

describe("dbTlsOptions", () => {
  it("uses no TLS by default", () => {
    expect(dbTlsOptions(undefined)).toBeUndefined();
    expect(dbTlsOptions("")).toBeUndefined();
    expect(dbTlsOptions("false")).toBeUndefined();
  });

  it("encrypts without checking the certificate for skip-verify", () => {
    expect(dbTlsOptions("skip-verify")).toEqual({ ssl: { rejectUnauthorized: false } });
  });

  it("encrypts and checks the certificate and host name for true", () => {
    expect(dbTlsOptions("true")).toEqual({
      ssl: { rejectUnauthorized: true, verifyIdentity: true },
    });
  });

  it("rejects anything else, naming the variable", () => {
    expect(() => dbTlsOptions("yes")).toThrow(/DB_TLS/);
  });
});
