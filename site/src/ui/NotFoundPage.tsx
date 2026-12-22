import { NOT_FOUND_COPY, useNotFoundMode } from '../core/views/not-found.ts';
import LoopArticle from './loop/LoopArticle.tsx';
import './NotFoundPage.css';

/**
 * The not-found page, run in the browser only (static hosts serve it for any missing address).
 * Under /loop/ it draws a loop newer than the build (the loop page's own article); anywhere else it
 * prints the not-found message under a misprint: "404" in two plates that missed each other.
 * While it reads its address it holds a quiet, busy box of the same height, so nothing jumps.
 */
export default function NotFoundPage() {
  const mode = useNotFoundMode();
  if (mode === 'wait') return <div className="notfound notfound--wait" aria-busy="true" />;
  if (mode === 'loop') {
    return (
      <div data-shared-host="loop-title">
        <LoopArticle />
      </div>
    );
  }
  return <NotFoundMessage />;
}

/** The message itself; also rendered without scripts (the page's <noscript>). */
export function NotFoundMessage() {
  return (
    <div className="notfound">
      <p className="notfound__misprint" aria-hidden="true">
        <span className="notfound__plate notfound__plate--blue">404</span>
        <span className="notfound__plate notfound__plate--ink">404</span>
      </p>
      <div className="notfound__words">
        <h1 className="notfound__heading">{NOT_FOUND_COPY.heading}</h1>
        <p className="notfound__text">
          {NOT_FOUND_COPY.pieces.map((piece, i) =>
            piece.href === undefined ? (
              piece.text
            ) : (
              <a key={i} href={piece.href}>
                {piece.text}
              </a>
            ),
          )}
        </p>
      </div>
    </div>
  );
}
