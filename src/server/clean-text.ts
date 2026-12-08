/**
 * Removes NUL and other non-printing control characters from user-supplied text.
 * PostgreSQL text columns cannot store NUL (the query fails with 22021), and the
 * other C0 controls have no place in names, notes or search terms. Tab, line
 * feed and carriage return are kept so multi-line clinical text is unchanged.
 */
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function cleanText(s: string): string {
  return s.replace(CONTROL_CHARS, "");
}
