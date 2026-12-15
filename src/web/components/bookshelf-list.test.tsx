// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { BookSummary } from "../../shared/types";
import { formatDate } from "../lib/format";
import { BookshelfList, type BookshelfSortKey } from "./bookshelf";

const book: BookSummary = {
  id: "a", title: "One", author: "J. Smith", importedAt: "2021-03-05T09:34:00Z",
  lastOpenedAt: "2022-02-01T12:00:00Z", finishedAt: null, readStatus: "reading",
  fileSizeBytes: 123, sourceFilename: "test.epub", rating: 4.5, coverUrl: null, bookshelves: [],
};
let root: ReturnType<typeof createRoot>;
const onSort = vi.fn();
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

async function render(key: BookshelfSortKey, showFilename = false) {
  await act(async () => root.render(
    <MemoryRouter>
      <BookshelfList books={[book]} density="compact" showFilename={showFilename}
        onChangeSort={onSort} sort={{ key, direction: "desc" }}
        onBookContextKeyDown={vi.fn()} onBookContextMenu={vi.fn()} />
    </MemoryRouter>,
  ));
}

test("default columns include a sortable status and keep half-star ratings in compact mode", async () => {
  await render("importedAt");
  expect([...document.querySelectorAll("th")].map(el => el.textContent)).toEqual([
    "Title", "Author", "Status", "Added", "Size",
  ]);
  expect(document.querySelector("tbody")?.textContent).toContain("Reading");
  expect(document.querySelector(".rating-stars")?.getAttribute("aria-label")).toContain("4.5");
  expect(document.querySelector(".books-table-date")?.textContent).toContain("2021");
  document.querySelector<HTMLButtonElement>('[title="Sort by Status"]')?.click();
  expect(onSort).toHaveBeenCalledWith("readStatus");
});

test("optional filenames and date labels follow the selected sort", async () => {
  await render("lastOpenedAt", true);
  expect(document.querySelector("tbody")?.textContent).toContain("test.epub");
  expect(document.querySelector('th[aria-sort="descending"]')?.textContent).toBe("Opened");
  expect(document.querySelector(".books-table-date")?.getAttribute("title")).toBe(formatDate(book.lastOpenedAt));
  await render("finishedAt");
  expect(document.querySelector('th[aria-sort="descending"]')?.textContent).toBe("Finished");
  expect(document.querySelector(".books-table-date")?.textContent).toBe("—");
});
