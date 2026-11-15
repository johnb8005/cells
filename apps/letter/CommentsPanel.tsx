import React, { useLayoutEffect, useRef, useState } from "react";
import { Check, MoreVertical, RotateCcw, Trash2 } from "lucide-react";
import {
  type CommentThread,
  addReply,
  commentAnchors,
  deleteThread,
  formatCommentDate,
  readThreads,
  setEntryText,
  setResolved,
} from "./editor/comments";
import "./CommentsPanel.css";

const AUTHOR_KEY = "letters-comment-author";

/** The name comments are signed with (asked once, like Word's user name). */
export function commentAuthor(): string {
  try {
    return localStorage.getItem(AUTHOR_KEY) || "You";
  } catch {
    return "You";
  }
}

function setCommentAuthor(name: string): void {
  try {
    localStorage.setItem(AUTHOR_KEY, name);
  } catch {
    /* private mode: keep the default */
  }
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

interface Props {
  root: HTMLElement | null;
  /** Bumped whenever the document changes */
  version: number;
  /** The comment the caret is in */
  activeId: string | null;
  /** A comment just added: open for typing */
  newId: string | null;
  onActivate: (id: string | null) => void;
  /** Run a change to the document as one undo step */
  change: (fn: (root: HTMLElement) => void) => void;
  onNewDone: () => void;
}

/**
 * The comments in the margin, like Word's: each one level with its text,
 * with replies, Resolve and Delete. Resolved comments fold into one line.
 */
export function CommentsPanel({
  root,
  version,
  activeId,
  newId,
  onActivate,
  change,
  onNewDone,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [tops, setTops] = useState<Record<string, number>>({});
  const threads = root ? readThreads(root) : [];

  // Line each card up with its text, pushing cards down where they'd overlap
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!panel || !root) return;
    const layout = () => {
      const base = panel.getBoundingClientRect().top;
      const next: Record<string, number> = {};
      let bottom = 0;
      const cards = Array.from(
        panel.querySelectorAll<HTMLElement>(".comment-card"),
      );
      // The active card sits at its text; the others make room around it
      for (const card of cards) {
        const id = card.dataset.comment!;
        const anchor = commentAnchors(root, id)[0];
        const want = anchor ? anchor.getBoundingClientRect().top - base : 0;
        const top = Math.max(want, bottom);
        next[id] = top;
        bottom = top + card.offsetHeight + 8;
      }
      setTops((prev) =>
        JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
      );
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(root);
    return () => observer.disconnect();
  });

  if (!threads.length) return null;
  return (
    <aside className="comments-panel" ref={panelRef} aria-label="Comments">
      {threads.map((thread) => (
        <CommentCard
          key={thread.id}
          thread={thread}
          top={tops[thread.id] ?? 0}
          active={thread.id === activeId}
          isNew={thread.id === newId}
          version={version}
          onActivate={() => {
            onActivate(thread.id);
            commentAnchors(root!, thread.id)[0]?.scrollIntoView({
              block: "nearest",
              behavior: "smooth",
            });
          }}
          change={change}
          onNewDone={onNewDone}
        />
      ))}
    </aside>
  );
}

function CommentCard({
  thread,
  top,
  active,
  isNew,
  onActivate,
  change,
  onNewDone,
}: {
  thread: CommentThread;
  top: number;
  active: boolean;
  isNew: boolean;
  version: number;
  onActivate: () => void;
  change: Props["change"];
  onNewDone: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [reply, setReply] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [menu, setMenu] = useState(false);
  const [author, setAuthor] = useState(commentAuthor);
  const first = thread.entries[0];
  const unsaved = isNew && first && !first.text;

  const save = () => {
    const text = draft.trim();
    if (!text) return;
    if (author.trim()) setCommentAuthor(author.trim());
    change((root) => {
      setEntryText(root, thread.id, 0, text);
      const p = root.querySelector<HTMLElement>(
        `.doc-comment[data-comment="${thread.id}"] > p`,
      );
      if (p && author.trim()) p.dataset.author = author.trim();
    });
    setDraft("");
    onNewDone();
  };

  const cancelNew = () => {
    change((root) => deleteThread(root, thread.id));
    onNewDone();
  };

  const sendReply = () => {
    const text = reply.trim();
    if (!text) return;
    change((root) =>
      addReply(root, thread.id, {
        author: commentAuthor(),
        date: new Date().toISOString(),
        text,
      }),
    );
    setReply("");
  };

  const saveEdit = (index: number) => {
    const text = draft.trim();
    if (text) change((root) => setEntryText(root, thread.id, index, text));
    setEditing(null);
    setDraft("");
  };

  if (thread.resolved && !active) {
    return (
      <div
        className="comment-card resolved"
        data-comment={thread.id}
        style={{ top }}
        onClick={onActivate}
        title="Resolved comment: click to show"
      >
        <Check size={14} />
        <span className="comment-resolved-text">
          {first?.author}: {first?.text}
        </span>
      </div>
    );
  }

  return (
    <div
      className={`comment-card${active || unsaved ? " active" : ""}${thread.resolved ? " is-resolved" : ""}`}
      data-comment={thread.id}
      style={{ top }}
      onMouseDown={() => !active && onActivate()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      {unsaved ? (
        <div className="comment-new">
          <label className="comment-author-field">
            <span className="comment-avatar">{initials(author)}</span>
            <input
              aria-label="Your name"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Your name"
            />
          </label>
          <textarea
            autoFocus
            aria-label="Comment"
            placeholder="Add a comment"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              // The change refocuses the page: keep the key out of it
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                save();
              }
              if (e.key === "Escape") {
                e.preventDefault();
                cancelNew();
              }
            }}
          />
          <div className="comment-actions">
            <button className="comment-button" onClick={cancelNew}>
              Cancel
            </button>
            <button
              className="comment-button primary"
              disabled={!draft.trim()}
              onClick={save}
            >
              Comment
            </button>
          </div>
        </div>
      ) : (
        <>
          {thread.entries.map((entry, i) => (
            <div className="comment-entry" key={i}>
              <div className="comment-head">
                <span className="comment-avatar">{initials(entry.author)}</span>
                <div className="comment-who">
                  <strong>{entry.author}</strong>
                  <span>{formatCommentDate(entry.date)}</span>
                </div>
                {i === 0 && (
                  <>
                    <button
                      className="comment-icon"
                      title={thread.resolved ? "Reopen" : "Resolve"}
                      aria-label={thread.resolved ? "Reopen" : "Resolve"}
                      onClick={() =>
                        change((root) =>
                          setResolved(root, thread.id, !thread.resolved),
                        )
                      }
                    >
                      {thread.resolved ? (
                        <RotateCcw size={15} />
                      ) : (
                        <Check size={15} />
                      )}
                    </button>
                    <div className="comment-menu-wrap">
                      <button
                        className="comment-icon"
                        aria-label="More"
                        title="More"
                        onClick={() => setMenu(!menu)}
                      >
                        <MoreVertical size={15} />
                      </button>
                      {menu && (
                        <div className="comment-menu" role="menu">
                          <button
                            role="menuitem"
                            onClick={() => {
                              setMenu(false);
                              setEditing(0);
                              setDraft(entry.text);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            role="menuitem"
                            className="danger"
                            onClick={() => {
                              setMenu(false);
                              change((root) => deleteThread(root, thread.id));
                            }}
                          >
                            <Trash2 size={14} /> Delete comment
                          </button>
                        </div>
                      )}
                    </div>
                  </>
                )}
              </div>
              {editing === i ? (
                <div className="comment-new">
                  <textarea
                    autoFocus
                    aria-label="Edit comment"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                        e.preventDefault();
                        saveEdit(i);
                      }
                      if (e.key === "Escape") setEditing(null);
                    }}
                  />
                  <div className="comment-actions">
                    <button
                      className="comment-button"
                      onClick={() => setEditing(null)}
                    >
                      Cancel
                    </button>
                    <button
                      className="comment-button primary"
                      onClick={() => saveEdit(i)}
                    >
                      Save
                    </button>
                  </div>
                </div>
              ) : (
                <p className="comment-text">{entry.text}</p>
              )}
            </div>
          ))}
          {active && !thread.resolved && (
            <div className="comment-reply">
              <input
                aria-label="Reply"
                placeholder="Reply"
                value={reply}
                onChange={(e) => setReply(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    sendReply();
                  }
                }}
              />
              {reply.trim() && (
                <button className="comment-button primary" onClick={sendReply}>
                  Reply
                </button>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
