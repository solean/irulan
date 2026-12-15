// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { BookSummary } from "../../shared/types";
import { BookshelfGrid } from "./bookshelf";

const book: BookSummary = {
  id: "a", title: "A long title without a jacket", author: "J. Smith",
  importedAt: "2026-01-01T12:00:00Z", lastOpenedAt: null, finishedAt: null,
  readStatus: "unread", fileSizeBytes: 100, sourceFilename: "one.epub",
  rating: null, coverUrl: null, bookshelves: [],
};
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function render(overrides: Partial<BookSummary> = {}) {
  await act(async () => root.render(
    <MemoryRouter>
      <BookshelfGrid books={[{ ...book, ...overrides }]} density="compact" sortKey="lastOpenedAt"
        onOpenActionMenu={vi.fn()} onBookContextKeyDown={vi.fn()} onBookContextMenu={vi.fn()} />
    </MemoryRouter>,
  ));
}

test("captions distinguish reading state from half-star ratings", async () => {
  await render({ readStatus: "reading", rating: 4.5, lastOpenedAt: book.importedAt });
  expect(document.querySelector(".book-card")?.getAttribute("aria-label")).toContain("Reading, 4.5 out of 5 stars");
  expect(document.querySelector(".book-score")?.textContent).toBe("4.5");
  expect(document.querySelector(".book-meta")?.textContent).toContain("Opened");
  await render({ readStatus: "finished" });
  expect(document.querySelector(".book-score, .book-reading-mark, .book-meta")).toBeNull();
  await render();
  expect(document.body.textContent).not.toContain("Unread");
});

test("missing and broken covers use the same title and author jacket", async () => {
  await render();
  const cover = () => document.querySelector<HTMLElement>(".book-cover-fallback");
  const color = cover()?.style.backgroundColor;
  expect(color).toBeTruthy();
  expect(cover()?.textContent).toContain(book.title);
  expect(cover()?.textContent).toContain(book.author);
  await render({ coverUrl: "/broken.jpg" });
  await act(async () => { document.querySelector("img")?.dispatchEvent(new Event("error")); });
  expect(cover()?.style.backgroundColor).toBe(color);
});
