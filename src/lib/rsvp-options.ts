/**
 * PP-43 · the prototype's answer options, in one place.
 *
 * The guest form (/rsvp) and the admin form (/admin/rsvp) share these lists,
 * so the two cannot drift: same options, same wording, same field names.
 *
 * The field names double as the prefixes used in the stored text
 * (see `rsvp-diet.ts`).
 */

import type { PillGroup } from "./rsvp-pills";
export const ALLERGY_OPTIONS = [
  { value: "Marisco", label: "Marisco" },
  { value: "Pescado", label: "Pescado" },
  { value: "Frutos secos", label: "Frutos secos" },
  { value: "Cacahuete", label: "Cacahuete" },
  { value: "Huevo", label: "Huevo" },
  { value: "Proteína de la leche", label: "Proteína de la leche" },
  { value: "Otra", label: "Otra" },
] as const;

export const INTOLERANCE_OPTIONS = [
  { value: "Gluten / celiaquía", label: "Gluten / celiaquía" },
  { value: "Lactosa", label: "Lactosa" },
  { value: "Fructosa", label: "Fructosa" },
  { value: "Otra", label: "Otra" },
] as const;

export const DIET_OPTIONS = [
  { value: "Sin restricciones", label: "Sin restricciones" },
  { value: "Vegetariana", label: "Vegetariana" },
  { value: "Vegana", label: "Vegana" },
  { value: "Embarazo", label: "Embarazo" },
] as const;

export const DRINK_OPTIONS = [
  { value: "Vino", label: "Vino" },
  { value: "Cerveza", label: "Cerveza" },
  { value: "Cava / champán", label: "Cava / champán" },
  { value: "Copas y cócteles", label: "Copas y cócteles" },
  { value: "Sin alcohol", label: "Sin alcohol" },
] as const;

/** Builds the three dietary groups with the values already selected. */
export function dietaryGroups(selected: {
  allergies: string[];
  intolerances: string[];
  diet: string[];
}): PillGroup[] {
  return [
    {
      name: "allergy",
      legend: "¿Tienes alguna alergia o intolerancia alimentaria?",
      hint: "Incluye a tus acompañantes. Se lo pasaremos a la cocina del pazo.",
      options: [...ALLERGY_OPTIONS],
      selected: selected.allergies,
    },
    {
      name: "intolerance",
      legend: "¿Alguna intolerancia?",
      hint: "Marca también el gluten o la lactosa si te affects.",
      options: [...INTOLERANCE_OPTIONS],
      selected: selected.intolerances,
    },
    {
      name: "diet",
      legend: "¿Alguna dieta especial?",
      options: [...DIET_OPTIONS],
      selected: selected.diet,
      exclusive: "Sin restricciones",
    },
  ];
}

/** The drinks group. */
export function drinkGroup(selected: string[]): PillGroup {
  return {
    name: "drinks",
    legend: "¿Qué te apetece beber?",
    options: [...DRINK_OPTIONS],
    selected,
  };
}

/**
 * Splits a stored drinks value back into the pills and the free text.
 *
 * The drinks are stored as one list: the pills the guest ticked, then the
 * free-text "otra marca o copa". On the way back, the free text goes into its
 * own box and the pills come back ticked.
 *
 * The split is exact, not by substring: "Vino tinto" is a drink the guest
 * wrote, not the "Vino" pill, so it stays in the free-text box. Both end up
 * in the stored list, which is right — the guest asked for both.
 */
export function splitDrinks(stored: string | null): { pills: string[]; other: string } {
  const values = stored ? stored.split(", ").filter((value) => value !== "") : [];
  const known: string[] = DRINK_OPTIONS.map((option) => option.value);
  return {
    pills: values.filter((value) => known.includes(value)),
    other: values.filter((value) => !known.includes(value)).join(", "),
  };
}
