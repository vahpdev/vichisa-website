/**
 * PP-48 · validation for the gift account number.
 *
 * The IBAN is typed by hand into `src/config.ts`, and a typo would put a
 * wrong account number in front of every guest — with no way to notice
 * until someone tries to send money. These checks make the mistake loud
 * before it can ship.
 */

/**
 * The Spanish IBAN format: ES + 2 check digits + a 20-digit BBAN
 * (4 bank + 4 branch + 2 account check + 10 account).
 */
const SPANISH_IBAN = /^ES\d{2}\d{20}$/;

/**
 * The checksum of an IBAN: move the first four characters to the end,
 * replace each letter by its position in the alphabet (A = 10 … Z = 35),
 * and check that the number is congruent to 1 modulo 97.
 */
export function ibanChecksumValid(iban: string): boolean {
  const compact = iban.replace(/[\s-]/g, "").toUpperCase();
  if (!SPANISH_IBAN.test(compact)) return false;

  const rearranged = compact.slice(4) + compact.slice(0, 4);
  let remainder = 0;
  for (const character of rearranged) {
    const digits = /[A-Z]/.test(character)
      ? String(character.charCodeAt(0) - 55) // A = 10 … Z = 35
      : character;
    for (const digit of digits) {
      remainder = (remainder * 10 + Number(digit)) % 97;
    }
  }
  return remainder === 1;
}

/**
 * Checks the account number before it is published.
 *
 * Returns the problems found, so the caller can refuse to build rather than
 * show a wrong number to the guests.
 */
export function validateIban(iban: string, pending: boolean): string[] {
  const problems: string[] = [];

  if (pending) {
    // While the number is pending it must not look like a real one.
    if (!iban.includes("0000")) {
      problems.push("El IBAN pendiente no debería parecerse a una cuenta real.");
    }
    return problems;
  }

  const compact = iban.replace(/[\s-]/g, "");
  if (compact.length !== 24) {
    problems.push(`El IBAN debe tener 24 caracteres, tiene ${compact.length}.`);
  }
  if (!/^ES/.test(compact)) {
    problems.push("El IBAN debe empezar por ES.");
  }
  if (!ibanChecksumValid(iban)) {
    problems.push("El IBAN no supera la comprobación del dígito de control.");
  }
  return problems;
}
