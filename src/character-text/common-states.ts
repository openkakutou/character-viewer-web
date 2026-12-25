/** A state number the engine's own common states define when the `.def` does not give them (`stcommon`): standing, jumping, being hit. */
export function isCommonState(number: number): boolean {
  return number < 200 || number >= 5000;
}

/** A state a move only goes back to: standing, crouching, jumping, landing, or being hit and lying down. */
export function isRestState(number: number): boolean {
  return number < 200 || (number >= 5000 && number < 6000);
}
