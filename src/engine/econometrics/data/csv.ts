/**
 * Parse comma-separated values with RFC-4180-style quoted fields.
 * Supports escaped double quotes, embedded line breaks and UTF-8 BOM.
 * Rejects malformed quoting and rows with inconsistent column counts.
 */
export function parseCsv(input: string): string[][] {
  const source = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closedQuote = false;

  const finishField = () => {
    row.push(field.trim());
    field = '';
    closedQuote = false;
  };
  const finishRow = () => {
    finishField();
    if (row.some(cell => cell.length > 0)) rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"') {
        if (source[i + 1] === '"') { field += '"'; i++; }
        else { quoted = false; closedQuote = true; }
      } else {
        field += ch;
      }
      continue;
    }

    if (closedQuote) {
      if (ch === ',') finishField();
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && source[i + 1] === '\n') i++;
        finishRow();
      } else if (ch.trim() === '') {
        // Permit insignificant whitespace between a closing quote and delimiter.
      } else {
        throw new Error(`Unexpected character after closing quote at character ${i + 1}.`);
      }
      continue;
    }

    if (ch === '"') {
      if (field.trim().length !== 0) {
        throw new Error(`Unexpected quote inside an unquoted field at character ${i + 1}.`);
      }
      field = '';
      quoted = true;
    } else if (ch === ',') {
      finishField();
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      finishRow();
    } else {
      field += ch;
    }
  }

  if (quoted) throw new Error('Unclosed quoted field in CSV.');
  finishField();
  if (row.some(cell => cell.length > 0)) rows.push(row);

  const width = rows[0]?.length ?? 0;
  const malformed = rows.findIndex((r, i) => i > 0 && r.length !== width);
  if (malformed >= 0) {
    throw new Error(`Row ${malformed + 1} has ${rows[malformed].length} columns; expected ${width}.`);
  }
  return rows;
}
