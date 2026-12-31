const WHOLE_NUMBER_PATTERN = /^[1-9]\d*$/

/** The value of an option such as --limit. Fails when it isn't a whole number above 0. */
export function readWholeNumber(optionName: string, value: string): number {
  if (!WHOLE_NUMBER_PATTERN.test(value)) {
    throw new Error(`--${optionName} must be a whole number above 0, not "${value}".`)
  }

  return Number(value)
}
