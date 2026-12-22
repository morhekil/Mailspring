/** Source offsets of a selection or an element. A cursor has equal ends. */
export interface Range {
  from: number;
  to: number;
}

export interface RevealState {
  ranges: Range[];
  focused: boolean;
  readOnly: boolean;
}

/** Shows an element's syntax while a selection touches it, edges included. */
export function isRevealed(element: Range, { ranges, focused, readOnly }: RevealState): boolean {
  if (!focused || readOnly) return false;
  return ranges.some(({ from, to }) => from <= element.to && to >= element.from);
}
