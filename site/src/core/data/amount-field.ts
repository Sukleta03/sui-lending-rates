import { useCallback, useMemo, useState } from 'react';
import { amountInput, amountNote, amountTooLong } from '../backend.ts';

/** Every amount field of the site: what it keeps of the typed text, what it refuses, and the line under it. */

/** A field takes at most this many whole digits (up to 999,999,999). */
export const AMOUNT_WHOLE_DIGITS = 9;

/** The line under a field after it refused an amount with more whole digits. */
export const AMOUNT_LIMIT_NOTE = `The field takes at most ${AMOUNT_WHOLE_DIGITS} whole digits.`;

/**
 * The field's text after the visitor typed or pasted `raw` over `previous`: as typed, or `previous`
 * unchanged and `refused` when the amount has more whole digits than the field takes. Digits are
 * never cut from the middle of an amount.
 */
export function nextAmount(previous: string | null, raw: string): { text: string | null; refused: boolean } {
  return amountTooLong(raw, AMOUNT_WHOLE_DIGITS) ? { text: previous, refused: true } : { text: amountInput(raw), refused: false };
}

/** The line under a field that holds `text`: the refusal, else how the text was read where that is not plain; `null` for none. */
export function amountFieldNote(text: string, refusals: number): string | null {
  return refusals > 0 ? AMOUNT_LIMIT_NOTE : amountNote(text);
}

/** What a visitor typed in one amount field. */
export interface AmountField {
  /** The text typed; `null` until the visitor types. */
  typed: string | null;
  /** The refusals in a row so far: each one puts the line under the field up anew, so it is said again. */
  refusals: number;
  /** Takes what the visitor typed. */
  type: (raw: string) => void;
}

export function useAmountField(): AmountField {
  const [state, setState] = useState<{ typed: string | null; refusals: number }>({ typed: null, refusals: 0 });
  const type = useCallback(
    (raw: string) =>
      setState((before) => {
        const next = nextAmount(before.typed, raw);
        return { typed: next.text, refusals: next.refused ? before.refusals + 1 : 0 };
      }),
    [],
  );
  return useMemo(() => ({ ...state, type }), [state, type]);
}
