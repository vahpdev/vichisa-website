/**
 * Minimal RFC-4180 CSV parser for the published Google Sheet.
 *
 * The sheet is a small, trusted export, but names carry commas, accents and
 * emoji, and Google publishes with CRLF endings — so a naive `split(",")` is
 * not enough. Handles quoted fields, escaped `""` quotes, embedded newlines,
 * a leading BOM, and both `\r\n` and `\n` terminators. UTF-8 is free: the
 * content is already a JS string.
 */

/** Splits CSV text into rows of string fields. Empty trailing row is dropped. */
export function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0; // strip BOM
  const endRow = () => {
    row.push(field);
    field = "";
    rows.push(row);
    row = [];
  };

  while (i < text.length) {
    const char = text[i];
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += char;
      i++;
      continue;
    }
    if (char === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (char === ",") {
      row.push(field);
      field = "";
      i++;
      continue;
    }
    if (char === "\r") {
      endRow();
      i += text[i + 1] === "\n" ? 2 : 1;
      continue;
    }
    if (char === "\n") {
      endRow();
      i++;
      continue;
    }
    field += char;
    i++;
  }

  // Final row, unless the text ended right after a newline.
  if (field !== "" || row.length > 0) endRow();
  // Drop rows that are entirely blank (e.g. an empty line in the middle).
  return rows.filter((fields) => fields.some((value) => value.trim() !== ""));
}

/**
 * Maps a header row to a column index by (trimmed, lower-cased) name, so the
 * import is robust to column reordering and stray whitespace. Returns -1 for
 * a column that is not present.
 */
export function columnIndex(header: string[], name: string): number {
  const wanted = name.trim().toLowerCase();
  return header.findIndex((cell) => cell.trim().toLowerCase() === wanted);
}
