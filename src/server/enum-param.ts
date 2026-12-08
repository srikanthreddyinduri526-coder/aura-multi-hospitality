/**
 * Narrows an untrusted query-string value to a member of a Prisma enum.
 * Unknown values become undefined so list pages ignore them instead of
 * passing them to the database (which rejects them with a 500).
 */
export function enumParam<E extends Record<string, string>>(e: E, value: string | null | undefined): E[keyof E] | undefined {
  return value && (Object.values(e) as string[]).includes(value) ? (value as E[keyof E]) : undefined;
}
