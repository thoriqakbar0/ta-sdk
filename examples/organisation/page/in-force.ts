export interface InForce<Unit, Name extends keyof Unit> {
  readonly value: NonNullable<Unit[Name]>
  /** The unit that set it. */
  readonly from: Unit
}

/**
 * The rule for every setting: a unit that has not set it follows the nearest unit above that has.
 * `line` is the unit itself, then its parent, and so on up to the top. Nothing comes back when none
 * of them has set it.
 */
export const inForce = <Unit extends object, Name extends keyof Unit>(
  line: ReadonlyArray<Unit>,
  name: Name,
): InForce<Unit, Name> | undefined => {
  // Only `null` follows. 0 and `false` are values that somebody chose.
  const from = line.find((unit) => unit[name] !== null)
  return from && { value: from[name] as NonNullable<Unit[Name]>, from }
}

/**
 * Whether the way up goes on where this person cannot follow it. Something that nobody in `line` has
 * set may then be set further up.
 */
export const goesOnAbove = (line: ReadonlyArray<{ readonly parentId: string | null }>): boolean =>
  (line.at(-1)?.parentId ?? null) !== null
