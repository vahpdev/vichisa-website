import { describe, expect, it } from "vitest";

import { ibanChecksumValid, validateIban } from "../src/lib/iban";

/**
 * PP-48 · the account number is typed by hand into `src/config.ts`. These
 * checks make a typo loud at build time instead of putting a wrong number in
 * front of every guest.
 */
describe("iban checksum", () => {
  it("accepts valid Spanish IBANs", () => {
    // A well-known Spanish IBAN and one with a valid control digit.
    expect(ibanChecksumValid("ES9121000418450200051332")).toBe(true);
    expect(ibanChecksumValid("ES91 2100 0418 4502 0005 1332")).toBe(true);
  });

  it("rejects an IBAN with a wrong control digit", () => {
    expect(ibanChecksumValid("ES9121000418450200051333")).toBe(false);
  });

  it("rejects a malformed IBAN", () => {
    expect(ibanChecksumValid("ES91 2100")).toBe(false);
    expect(ibanChecksumValid("")).toBe(false);
    expect(ibanChecksumValid("PT9121000418450200051332")).toBe(false);
  });
});

describe("validateIban", () => {
  it("accepts the placeholder while the number is pending", () => {
    expect(validateIban("ES00 0000 0000 0000 0000 0000", true)).toEqual([]);
  });

  it("rejects a pending IBAN that looks like a real account", () => {
    const problems = validateIban("ES91 2100 0418 4502 0005 1332", true);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("cuenta real");
  });

  it("accepts a valid account once it is published", () => {
    expect(validateIban("ES91 2100 0418 4502 0005 1332", false)).toEqual([]);
  });

  it("rejects a published IBAN with the wrong length or country", () => {
    expect(validateIban("ES91 2100 0418", false).join(" ")).toContain("24 caracteres");
    expect(validateIban("PT91 2100 0418 4502 0005 1332", false).join(" ")).toContain("ES");
  });

  it("rejects a published IBAN that fails the control digit", () => {
    expect(validateIban("ES91 2100 0418 4502 0005 1333", false).join(" ")).toContain(
      "dígito de control",
    );
  });
});
