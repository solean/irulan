import { useEffect, useState } from "react";

import type { BookSummary } from "../../shared/types";
import { api } from "../lib/api";
import { formatDisplayTitle } from "../lib/format";
import { getReaderSearch, openReaderWindow } from "../lib/navigation";
import { onReaderOpened } from "../lib/reader-events";
import { BookCover } from "./book";

export function RecentReads({ bookshelfId }: { bookshelfId: string | null }) {
  const [books, setBooks] = useState<BookSummary[]>([]);

  useEffect(() => {
    let latest = 0;
    async function refresh() {
      const request = ++latest;
      try {
        const page = await api.listBooks({
          readStatus: "reading", sort: "lastOpenedAt", direction: "desc", limit: 2,
        });
        // Books can be marked Reading before their first open. The server
        // puts undated rows last, so filtering after the limit is safe.
        if (request === latest) setBooks(page.books.filter(book => book.lastOpenedAt));
      } catch {
        // Shortcuts are optional. Retry when the library regains focus.
        if (request === latest) setBooks([]);
      }
    }
    void refresh();
    const unsubscribe = onReaderOpened(refresh);
    window.addEventListener("focus", refresh);
    return () => {
      latest++;
      unsubscribe?.();
      window.removeEventListener("focus", refresh);
    };
  }, []);

  if (!books.length) return null;
  return (
    <section aria-labelledby="recent-reads-heading" className="recent-reads">
      <div className="sidebar-section-title" id="recent-reads-heading">Continue reading</div>
      {books.map(book => (
        <button
          aria-label={`Continue reading ${book.title} by ${book.author}`}
          className="sidebar-item"
          key={book.id}
          onClick={() => openReaderWindow(book.id, getReaderSearch(bookshelfId))}
          title={`${book.title} — ${book.author}`}
          type="button"
        >
          <BookCover book={book} />
          <span className="recent-read-copy">
            <strong>{formatDisplayTitle(book.title)}</strong>
            <span>{book.author}</span>
          </span>
        </button>
      ))}
    </section>
  );
}
