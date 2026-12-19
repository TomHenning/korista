export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const escapeField = (field: string | number | null): string => {
    if (field === null) {
      return '';
    }
    let str = String(field);
    // Spreadsheets run text that starts with = + - @ |, also after leading whitespace, as a
    // formula. A leading apostrophe makes it plain text. Numbers are written as they are.
    if (typeof field === 'string' && /^\s*[=+\-@|]|^[\t\r]/.test(str)) {
      str = "'" + str;
    }
    if (str.includes(';') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return '"' + str.replace(/"/g, '""') + '"';
    }
    return str;
  };

  const allRows = [header, ...rows];
  const lines = allRows.map((row) => row.map(escapeField).join(';'));
  return '\uFEFF' + lines.join('\r\n');
}
