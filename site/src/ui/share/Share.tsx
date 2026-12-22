import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { SharePost } from "../../core/views/share.ts";
import { Icon } from "../Icon.tsx";
import { drawShareCard } from "../../lib/share-card.ts";
import "./Share.css";

/**
 * "Share": a button that opens a dialog with a picture of the position (the press clipping, drawn
 * in the browser), the post's words to edit and the ways to send them. The phone's own share sheet
 * takes the picture, the words and the link as one post (Telegram, X, WhatsApp…); without it,
 * Telegram and X get the words and the link, and the picture is saved or copied to paste in.
 * "Show my amounts" off: `make` gets false and draws the position at the page's starting amount,
 * with none of the visitor's amounts in the picture, the words or the link. Nothing is sent to the site.
 *
 *   <Share make={(showAmounts) => loopPageShare(view, rates, { pathname, atMs, showAmounts })} />
 */

const WORDS = {
  button: "Share",
  title: "Share this position",
  deck: "A picture of it, a few words and a link that opens the same figures.",
  amounts: "Show my amounts",
  amountsOff:
    "Off: the picture uses the page’s example of about $1,000, none of your amounts.",
  text: "Words of the post",
  share: "More…",
  telegram: "Telegram",
  x: "X",
  copyImage: "Copy",
  save: "Download",
  copyText: "Link",
  close: "Close",
  edit: "Edit",
  drawing: "Drawing the picture…",
  notDrawn:
    "The picture could not be drawn here. The words and the link still work.",
  alt: "The picture that will be shared",
  fine: "The picture is drawn in your browser; nothing is sent to us.",
  copied: "Words and link copied.",
  imageCopied: "Picture copied: paste it into your post.",
  saved: "Picture saved.",
  failed: "That did not work here: try another way below.",
} as const;

/**
 * The marks of the ways to share, drawn here (nothing is loaded from Telegram or X): their logos in
 * their own colours, and plain ink strokes for the device's menu, download, copy and link.
 */
function Glyph({
  name,
}: {
  name: "share" | "telegram" | "x" | "download" | "copy" | "link";
}) {
  if (name === "telegram") {
    return (
      <svg className="share__glyph" viewBox="0 0 24 24" aria-hidden="true">
        <circle cx="12" cy="12" r="12" fill="#229ED9" />
        <path
          d="M5.5 11.7l11-4.3c.5-.2 1 .1.8.9l-1.9 8.8c-.1.6-.5.8-1 .5l-2.8-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.3-4.8c.2-.2 0-.3-.3-.1l-6.6 4.1-2.8-.9c-.6-.2-.6-.6.1-.8z"
          fill="#fff"
        />
      </svg>
    );
  }
  if (name === "x") {
    return (
      <svg className="share__glyph" viewBox="0 0 24 24" aria-hidden="true">
        <rect width="24" height="24" rx="4" fill="#000" />
        <path
          d="M6 6h3.2l3.1 4.3L15.8 6h1.6l-4.4 5.3L18 18h-3.2l-3.3-4.6L7.6 18H6l4.8-5.7z"
          fill="#fff"
        />
      </svg>
    );
  }
  const strokes = {
    share: "M12 3v12M7 8l5-5 5 5M5 13v7h14v-7",
    download: "M12 4v11M7 10l5 5 5-5M5 20h14",
    copy: "M9 9h11v11H9zM5 15H4V4h11v1",
    link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  } as const;
  return (
    <svg
      className="share__glyph"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path
        d={strokes[name]}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="square"
      />
    </svg>
  );
}

/** The post's words with the link after them, for the ways that take a single text. */
function withLink(text: string, url: string): string {
  return `${text.trim()} ${url}`;
}

export default function Share({
  make,
  className = "",
}: {
  make: (showAmounts: boolean) => SharePost;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  const [showAmounts, setShowAmounts] = useState(true);
  // The visitor's own words once edited; until then the post's.
  const [edited, setEdited] = useState<string | null>(null);
  // On a phone the words show as one line until the visitor asks to edit them.
  const [editing, setEditing] = useState(false);
  const textField = useRef<HTMLTextAreaElement>(null);
  // The last picture drawn, with the figures it was drawn from: only the picture of the figures now
  // in the dialog is shown or sent, so turning the amounts off never lets the old one out.
  const [drawn, setDrawn] = useState<{
    key: string;
    url: string;
    blob: Blob;
  } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const ids = useId();
  // Where the pointer went down: a press that starts in the sheet and ends on the backdrop
  // (a text selection dragged out) does not close the dialog.
  const downOnBackdrop = useRef(false);

  // Worked out when the dialog is open, from the figures of this moment.
  const post = useMemo(
    () => (open ? make(showAmounts) : null),
    [open, showAmounts, make],
  );
  const url = post ? new URL(post.path, window.location.origin).href : "";
  const text = edited ?? post?.text ?? "";
  const cardKey = post ? JSON.stringify(post.card) : "";
  const picture = drawn !== null && drawn.key === cardKey ? drawn : null;

  useEffect(() => {
    if (!post) return;
    let cancelled = false;
    const key = cardKey;
    drawShareCard(post.card, window.location.host)
      .then(
        (canvas) =>
          new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png")),
      )
      .then((blob) => {
        if (cancelled) return;
        if (!blob) throw new Error("no picture");
        setDrawn({ key, url: URL.createObjectURL(blob), blob });
      })
      .catch(() => {
        if (cancelled) return;
        setFailedKey(key);
        setStatus(WORDS.failed);
      });
    return () => {
      cancelled = true;
    };
    // The card's figures, not the object: a new object with the same figures draws nothing anew.
  }, [cardKey]);

  // A picture's address is given back once another replaces it, or the page drops the button.
  useEffect(
    () => () => {
      if (drawn) URL.revokeObjectURL(drawn.url);
    },
    [drawn],
  );

  // The dialog opens once its sheet is in the page, so focus and its name have something to land on.
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element || element.open) return;
    element.showModal();
    document.documentElement.classList.add("share-open");
  }, [open]);

  // A page that drops the button while the dialog is open still scrolls.
  useEffect(() => () => document.documentElement.classList.remove("share-open"), []);

  const openDialog = () => {
    setOpen(true);
    setStatus("");
    setFailedKey(null);
  };
  const closeDialog = () => dialog.current?.close();

  const file =
    picture && post
      ? new File([picture.blob], post.fileName, { type: "image/png" })
      : null;
  const canShareFile =
    typeof navigator !== "undefined" &&
    file !== null &&
    typeof navigator.canShare === "function" &&
    navigator.canShare({ files: [file] });
  const canCopyImage =
    typeof window !== "undefined" &&
    "ClipboardItem" in window &&
    typeof navigator.clipboard?.write === "function";

  const act = async (what: () => Promise<unknown> | unknown, done: string) => {
    try {
      await what();
      setStatus(done);
    } catch (error) {
      // The visitor closing the share sheet is not a failure.
      setStatus(
        error instanceof DOMException && error.name === "AbortError"
          ? ""
          : WORDS.failed,
      );
    }
  };
  const openOut = (href: string) =>
    window.open(href, "_blank", "noopener,noreferrer");

  return (
    <>
      <button
        type="button"
        className={`share-button ${className}`.trim()}
        aria-haspopup="dialog"
        onClick={openDialog}
      >
        <span>{WORDS.button}</span>
        <Icon name="arrow-out" className="share-button__arrow" />
      </button>
      <dialog
        ref={dialog}
        className="share"
        aria-labelledby={`${ids}-title`}
        onClose={() => {
          setOpen(false);
          setEdited(null);
          setEditing(false);
          document.documentElement.classList.remove("share-open");
        }}
        onPointerDown={(event) => {
          downOnBackdrop.current = event.target === dialog.current;
        }}
        onClick={(event) => {
          // A click on the backdrop (the dialog itself, outside its sheet) closes it.
          if (downOnBackdrop.current && event.target === dialog.current)
            closeDialog();
        }}
      >
        {post && (
          <div className="share__sheet">
            <header className="share__head">
              <h2 className="share__title" id={`${ids}-title`}>
                {WORDS.title}
              </h2>
              <p className="share__deck">{WORDS.deck}</p>
              <button
                type="button"
                className="share__close"
                aria-label={WORDS.close}
                onClick={closeDialog}
                autoFocus
              >
                ×
              </button>
            </header>
            <div
              className={`share__body${editing ? " share__body--editing" : ""}`}
            >
              <figure className="share__picture">
                {picture ? (
                  <img
                    src={picture.url}
                    alt={WORDS.alt}
                    width={1080}
                    height={1350}
                  />
                ) : (
                  <span className="share__drawing">
                    {failedKey === cardKey ? WORDS.notDrawn : WORDS.drawing}
                  </span>
                )}
              </figure>
              <div className="share__side">
                <label className="share__toggle">
                  <input
                    type="checkbox"
                    checked={showAmounts}
                    onChange={(event) => setShowAmounts(event.target.checked)}
                  />
                  <span>{WORDS.amounts}</span>
                </label>
                {!showAmounts && (
                  <p className="share__hint">{WORDS.amountsOff}</p>
                )}
                <label className="share__label" htmlFor={`${ids}-text`}>
                  {WORDS.text}
                </label>
                <button
                  type="button"
                  className="share__words"
                  aria-expanded={editing}
                  onClick={() => {
                    setEditing(true);
                    requestAnimationFrame(() => textField.current?.focus());
                  }}
                >
                  <span className="share__words-text">{text}</span>
                  <span className="share__words-edit">{WORDS.edit}</span>
                </button>
                <textarea
                  ref={textField}
                  id={`${ids}-text`}
                  className="share__text"
                  rows={4}
                  value={text}
                  onChange={(event) => setEdited(event.target.value)}
                />
                <p className="share__link">{url}</p>
                <ul className="share__acts" role="list">
                  {canShareFile && (
                    <li>
                      <button
                        type="button"
                        className="share__act"
                        title="Your device’s share menu: the picture, the words and the link"
                        onClick={() =>
                          act(
                            () =>
                              navigator.share({
                                files: [file!],
                                text: withLink(text, url),
                              }),
                            "",
                          )
                        }
                      >
                        <Glyph name="share" />
                        <span>{WORDS.share}</span>
                      </button>
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      className="share__act"
                      onClick={() =>
                        openOut(
                          `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text.trim())}`,
                        )
                      }
                    >
                      <Glyph name="telegram" />
                      <span>{WORDS.telegram}</span>
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      className="share__act"
                      onClick={() =>
                        openOut(
                          `https://x.com/intent/post?text=${encodeURIComponent(text.trim())}&url=${encodeURIComponent(url)}`,
                        )
                      }
                    >
                      <Glyph name="x" />
                      <span>{WORDS.x}</span>
                    </button>
                  </li>
                  {picture && (
                    <li>
                      <a
                        className="share__act"
                        title="Save the picture"
                        href={picture.url}
                        download={post.fileName}
                        onClick={() => setStatus(WORDS.saved)}
                      >
                        <Glyph name="download" />
                        <span>{WORDS.save}</span>
                      </a>
                    </li>
                  )}
                  {canCopyImage && picture && (
                    <li>
                      <button
                        type="button"
                        className="share__act"
                        title="Copy the picture, to paste into a post"
                        onClick={() =>
                          act(
                            () =>
                              navigator.clipboard.write([
                                new ClipboardItem({
                                  "image/png": picture.blob,
                                }),
                              ]),
                            WORDS.imageCopied,
                          )
                        }
                      >
                        <Glyph name="copy" />
                        <span>{WORDS.copyImage}</span>
                      </button>
                    </li>
                  )}
                  <li>
                    <button
                      type="button"
                      className="share__act"
                      title="Copy the words and the link"
                      onClick={() =>
                        act(
                          () =>
                            navigator.clipboard.writeText(withLink(text, url)),
                          WORDS.copied,
                        )
                      }
                    >
                      <Glyph name="link" />
                      <span>{WORDS.copyText}</span>
                    </button>
                  </li>
                </ul>
                <p className="share__status" role="status">
                  {status}
                </p>
                <p className="share__fine">{WORDS.fine}</p>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
