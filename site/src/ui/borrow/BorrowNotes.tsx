import type { BorrowNote } from '../../core/views/borrow.ts';
import { typeset } from '../../lib/typeset.ts';
import './BorrowNotes.css';

/**
 * BorrowNotes: what to know before a loan, each point under its own heading, in two columns of
 * ruled notes. Static: no client directive.
 *
 *   <BorrowNotes notes={BORROW_NOTES} />
 */
export default function BorrowNotes({ notes }: { notes: readonly BorrowNote[] }) {
  return (
    <div className="bnotes">
      {notes.map((note) => (
        <section key={note.heading} className="bnotes__note">
          <h2 className="bnotes__title">{note.heading}</h2>
          <p className="bnotes__text">{typeset(note.text)}</p>
        </section>
      ))}
    </div>
  );
}
