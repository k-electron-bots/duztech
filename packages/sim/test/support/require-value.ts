/** Fail at the missing fixture value instead of masking it with a cast or default. */
export function requireValue<T>(value: T, context: string): NonNullable<T> {
  if (value === undefined || value === null) throw new Error(`Missing ${context}`)
  return value
}
