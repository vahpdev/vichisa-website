/**
 * PP-43 · the shape of a checkbox group.
 *
 * Kept in its own plain-TS module so the lib code can use it without importing
 * an `.astro` component (which TypeScript cannot resolve outside a build).
 * `PillGroup.astro` renders this; `rsvp-options.ts` builds the instances.
 */

export interface PillOption {
  /** The value sent in the form and stored in the text. */
  value: string;
  /** What the guest reads. */
  label: string;
}

export interface PillGroup {
  /** The form field name; also the prefix used in the stored text. */
  name: string;
  /** The question, as the legend of the fieldset. */
  legend: string;
  /** The small print under the legend. */
  hint?: string;
  options: PillOption[];
  /** The values already selected. */
  selected: string[];
  /** An option that clears the others when picked ("Sin restricciones"). */
  exclusive?: string;
}
