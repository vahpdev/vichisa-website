import { describe, expect, it } from "vitest";

import {
  canonicalPills,
  formatDietaryNotes,
  parseDietaryNotes,
  parsePillList,
} from "../src/lib/rsvp-diet";
import { splitDrinks } from "../src/lib/rsvp-options";

/**
 * PP-43 · the dietary answer travels as free text in `rsvps.dietary_notes`:
 * the pill lines first, then the free-text details. These tests pin the
 * format so the panel, the email and the CSV all read the same thing.
 */
describe("dietary answer format", () => {
  it("writes the three pill groups as prefixed lines, then the details", () => {
    const text = formatDietaryNotes({
      allergies: ["Marisco", "Cacahuete"],
      intolerances: ["Lactosa"],
      diet: ["Vegetariana"],
      details: "Marcos: alergia grave al marisco",
    });
    expect(text).toBe(
      "Alergias: Marisco, Cacahuete\nIntolerancias: Lactosa\nDieta: Vegetariana\nMarcos: alergia grave al marisco",
    );
  });

  it("omits a group with nothing selected", () => {
    const text = formatDietaryNotes({
      allergies: [],
      intolerances: [],
      diet: ["Vegana"],
      details: "",
    });
    expect(text).toBe("Dieta: Vegana");
  });

  it("keeps only the details when no pill is selected", () => {
    const text = formatDietaryNotes({
      allergies: [],
      intolerances: [],
      diet: [],
      details: "Sin nada especial",
    });
    expect(text).toBe("Sin nada especial");
  });

  it("returns an empty answer for blank or null text", () => {
    const empty = { allergies: [], intolerances: [], diet: [], details: "" };
    expect(parseDietaryNotes(null)).toEqual(empty);
    expect(parseDietaryNotes("")).toEqual(empty);
    expect(parseDietaryNotes("   \n  ")).toEqual(empty);
  });

  it("reads the pills and the details back apart", () => {
    const answer = parseDietaryNotes(
      "Alergias: Marisco, Cacahuete\nIntolerancias: Lactosa\nDieta: Vegetariana\nMarcos: alergia grave",
    );
    expect(answer.allergies).toEqual(["Marisco", "Cacahuete"]);
    expect(answer.intolerances).toEqual(["Lactosa"]);
    expect(answer.diet).toEqual(["Vegetariana"]);
    expect(answer.details).toBe("Marcos: alergia grave");
  });

  it("round-trips every answer the guest could produce", () => {
    const answers = [
      {
        allergies: [],
        intolerances: [],
        diet: [],
        details: "",
      },
      {
        allergies: ["Marisco"],
        intolerances: [],
        diet: [],
        details: "",
      },
      {
        allergies: ["Marisco", "Cacahuete"],
        intolerances: ["Gluten / celiaquía"],
        diet: ["Sin restricciones"],
        details: "Contaminación cruzada en la cocina",
      },
      {
        allergies: [],
        intolerances: [],
        diet: ["Embarazo"],
        details: "Primera línea\nSegunda línea",
      },
    ];
    for (const answer of answers) {
      expect(parseDietaryNotes(formatDietaryNotes(answer))).toEqual(answer);
    }
  });

  it("treats a free-text line that starts with a colon as details, not a group", () => {
    const answer = parseDietaryNotes("Alergias: Marisco\nnota: algo");
    expect(answer.allergies).toEqual(["Marisco"]);
    expect(answer.details).toBe("nota: algo");
  });

  it("ignores an unknown prefix and keeps it as details", () => {
    const answer = parseDietaryNotes("Inventario: algo\nAlergias: Huevo");
    expect(answer.allergies).toEqual(["Huevo"]);
    expect(answer.details).toBe("Inventario: algo");
  });

  it("splits a comma-separated pill list, dropping blanks", () => {
    expect(parsePillList(" Vino , Cerveza ,, ")).toEqual(["Vino", "Cerveza"]);
    expect(parsePillList("")).toEqual([]);
  });

  it("canonicalises the pills so the order does not matter", () => {
    expect(canonicalPills(["Vino", "Cerveza"])).toBe(canonicalPills(["Cerveza", "Vino"]));
    expect(canonicalPills(["Vino", "Cerveza"])).toBe("Cerveza, Vino");
  });
});

describe("splitDrinks", () => {
  it("splits the pills from the free text", () => {
    expect(splitDrinks("Vino, Cerveza, gin-tonic con Nordés")).toEqual({
      pills: ["Vino", "Cerveza"],
      other: "gin-tonic con Nordés",
    });
  });

  it("keeps a free-text drink that merely contains a pill name", () => {
    // "Vino tinto" is a drink the guest wrote, not the "Vino" pill. It has to
    // stay in the free-text box, or it would be shown twice.
    expect(splitDrinks("Vino, Vino tinto")).toEqual({
      pills: ["Vino"],
      other: "Vino tinto",
    });
    expect(splitDrinks("Vino tinto")).toEqual({ pills: [], other: "Vino tinto" });
  });

  it("handles an empty or null value", () => {
    expect(splitDrinks(null)).toEqual({ pills: [], other: "" });
    expect(splitDrinks("")).toEqual({ pills: [], other: "" });
  });
});
