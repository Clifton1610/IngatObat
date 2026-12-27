/**
 * Minimal, XSS-safe markdown renderer for assistant text: **bold**, _italic_,
 * bullet lines and line breaks. Builds React elements; never injects HTML.
 */
import { Fragment, type ReactNode } from "react";

function inline(text: string, keyBase: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|_[^_]+_)/g;
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(re)) {
    if (m.index! > last) out.push(text.slice(last, m.index));
    const token = m[0];
    out.push(
      token.startsWith("**") ? <strong key={`${keyBase}-${i++}`}>{token.slice(2, -2)}</strong> : <em key={`${keyBase}-${i++}`}>{token.slice(1, -1)}</em>,
    );
    last = m.index! + token.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, i) => {
        const bullet = line.match(/^\s*(?:[-*•])\s+(.*)$/);
        if (bullet) {
          return (
            <span key={i} className="flex gap-2">
              <span aria-hidden>•</span>
              <span>{inline(bullet[1], `l${i}`)}</span>
            </span>
          );
        }
        return (
          <Fragment key={i}>
            {inline(line, `l${i}`)}
            {i < lines.length - 1 && <br />}
          </Fragment>
        );
      })}
    </>
  );
}
