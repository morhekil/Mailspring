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

/** Where the selection has to be for an element's syntax to appear. */
export interface Reveal extends Range {
  /** Line markers ignore ranges, so selecting a list leaves its bullets drawn. */
  cursorOnly?: boolean;
}

/** Shows an element's syntax while a selection touches it, edges included. */
export function isRevealed(element: Reveal, { ranges, focused, readOnly }: RevealState): boolean {
  if (!focused || readOnly) return false;
  return ranges.some(
    ({ from, to }) =>
      from <= element.to && to >= element.from && (from === to || !element.cursorOnly)
  );
}
