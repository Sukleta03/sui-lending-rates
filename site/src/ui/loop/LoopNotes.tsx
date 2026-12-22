import { useMemo } from 'react';
import { datedText } from '../../core/data/format.ts';
import { useRates } from '../../core/data/store.ts';
import type { Note } from '../../core/data/strategy.ts';
import { notesAt, type NotesView } from '../../core/views/loop/page.ts';
import { pageRates } from '../../lib/page-rates.ts';
import { typeset } from '../../lib/typeset.ts';
import { RatesTime } from '../LiveBadge.tsx';

/**
 * The notes as numbered footnotes. They read the rates' time themselves, so a refresh that brings
 * nothing else does not render the article around them.
 */
export default function Notes({ notes }: { notes: NotesView }) {
  const at = useRates(pageRates()).updatedAtMs;
  const shown = useMemo(() => notesAt(notes, Math.max(at, notes.ratesAtMs)), [notes, at]);
  return (
    <ol className="notes" role="list">
      {shown.items.map((note, i) => (
        <li key={typeof note === 'string' ? note : datedText(note)} className="notes__item">
          <span className="notes__number" aria-hidden="true">
            {i + 1}
          </span>
          <p className="notes__text">
            <NoteText note={note} />
          </p>
        </li>
      ))}
    </ol>
  );
}

/** A note, the rates' time in it (if it names it) in a <time> element. */
function NoteText({ note }: { note: Note }) {
  if (typeof note === 'string') return <>{typeset(note)}</>;
  return (
    <>
      {typeset(note.before)}
      <RatesTime atMs={note.atMs} />
      {typeset(note.after)}
    </>
  );
}
