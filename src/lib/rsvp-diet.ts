/**
 * PP-43 · the dietary answer, stored as free text in the single column the
 * schema already has (`rsvps.dietary_notes`).
 *
 * The prototype asks three checkbox groups — allergies, intolerances and
 * special diets — for the whole invitation, plus a free-text box for the
 * details ("de quién es cada una"). The columns `attendees.allergies`,
 * `attendees.intolerances` and `attendees.diet` are per *person*, and the
 * agreed model is per *invitation*, so they stay unused.
 *
 * Everything therefore lives in `rsvps.dietary_notes` as prefixed lines:
 *
 *     Alergias: Marisco, Cacahuete
 *     Intolerancias: Lactosa
 *     Dieta: Vegetariana
 *     Marcos: alergia grave al marisco
 *
 * The free-text details follow the prefixed lines, so a reader can tell them
 * apart without parsing: any line that does not start with a known prefix is
 * part of the free text.
 *
 * The formatting is pure and reversible: `parseDietaryNotes(formatDietaryNotes(x))`
 * returns `x` for any input the guest could have produced.
 */

/** The three pill groups of the prototype, in the order they are shown. */
export const DIET_GROUPS = ["Alergias", "Intolerancias", "Dieta"] as const;

export type DietGroup = (typeof DIET_GROUPS)[number];

/** A parsed answer: the pills picked per group, plus the free-text details. */
export interface DietaryAnswer {
  /** Selected values per group. A group with nothing picked is absent. */
  allergies: string[];
  intolerances: string[];
  diet: string[];
  /** The free-text details ("de quién es cada una", contaminación cruzada…). */
  details: string;
}

/**
 * The prefix a group uses in the stored text. Kept short and stable: it is
 * written into D1 and read back by the panel, the email and the CSV.
 */
const GROUP_PREFIX: Record<DietGroup, string> = {
  Alergias: "Alergias",
  Intolerancias: "Intolerancias",
  Dieta: "Dieta",
};

/** Groups are stored in a fixed order so the text is stable between saves. */
const GROUP_ORDER: DietGroup[] = ["Alergias", "Intolerancias", "Dieta"];

function isDietGroup(value: string): value is DietGroup {
  return (DIET_GROUPS as readonly string[]).includes(value);
}

/**
 * Splits a comma-separated list of selected pills.
 *
 * Values are trimmed and empty ones dropped. The order the guest ticked the
 * boxes in is not meaningful, but it is preserved here so the text reads
 * naturally; the caller sorts when it needs a canonical form.
 */
export function parsePillList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
}

/** Builds the stored text for an answer: the pill lines, then the details. */
export function formatDietaryNotes(answer: DietaryAnswer): string {
  const lines: string[] = [];
  for (const group of GROUP_ORDER) {
    const values =
      answer[
        group === "Alergias" ? "allergies" : group === "Intolerancias" ? "intolerances" : "diet"
      ];
    if (values.length === 0) continue;
    lines.push(`${GROUP_PREFIX[group]}: ${values.join(", ")}`);
  }
  const details = answer.details.trim();
  if (details !== "") lines.push(details);
  return lines.join("\n");
}

/**
 * Reads the stored text back.
 *
 * A line that starts with a known group prefix is a pill line; everything
 * else is free text and keeps its original line breaks. A group with no line
 * simply has nothing selected.
 */
export function parseDietaryNotes(text: string | null): DietaryAnswer {
  const empty: DietaryAnswer = { allergies: [], intolerances: [], diet: [], details: "" };
  if (text === null || text.trim() === "") return empty;

  const values: Record<DietGroup, string[]> = {
    Alergias: [],
    Intolerancias: [],
    Dieta: [],
  };
  const freeText: string[] = [];

  for (const rawLine of text.split("\n")) {
    const line = rawLine.trim();
    if (line === "") continue;

    const separator = line.indexOf(":");
    if (separator > 0) {
      const prefix = line.slice(0, separator).trim();
      if (isDietGroup(prefix)) {
        values[prefix] = parsePillList(line.slice(separator + 1));
        continue;
      }
    }
    freeText.push(line);
  }

  return {
    allergies: values.Alergias,
    intolerances: values.Intolerancias,
    diet: values.Dieta,
    details: freeText.join("\n"),
  };
}

/**
 * A canonical form of a group, for comparing two answers (order-independent).
 * Used by the notification fingerprint: re-ticking the same pills in a
 * different order is not a change.
 */
export function canonicalPills(values: string[]): string {
  return [...values].sort((a, b) => a.localeCompare(b, "es")).join(", ");
}
