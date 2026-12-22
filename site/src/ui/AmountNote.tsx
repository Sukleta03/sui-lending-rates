import './AmountNote.css';

/**
 * AmountNote: the line under an amount field, from core's `amountFieldNote`. Always in the page,
 * empty until there is something to say; each refusal (`refusals`) puts the line up anew, so a
 * screen reader says it again. The field names it in `aria-describedby`.
 *
 *   <AmountNote id="earn-amount-note" note={view.amountNote} refusals={view.amountRefusals} />
 */
export default function AmountNote({ id, note, refusals }: { id: string; note: string | null; refusals: number }) {
  return (
    <p className="amount-note" id={id} role="status">
      {note !== null && <span key={refusals}>{note}</span>}
    </p>
  );
}
