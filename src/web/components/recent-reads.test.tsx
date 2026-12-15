// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import type { BookSummary } from "../../shared/types";
import { api } from "../lib/api";
import { openReaderWindow } from "../lib/navigation";
import { RecentReads } from "./recent-reads";

vi.mock("../lib/api", () => ({ api: { listBooks: vi.fn() } }));
vi.mock(import("../lib/navigation"), async (original) => ({
  ...await original(),
  openReaderWindow: vi.fn(),
}));

const book: BookSummary = {
  id: "one", title: "One", author: "Author", lastOpenedAt: "2025-02-01", finishedAt: null,
  coverUrl: null, readStatus: "reading", rating: null, importedAt: "2025-01-01",
  sourceFilename: "one.epub", fileSizeBytes: 15, bookshelves: [],
};
const page = {
  books: [book, { ...book, id: "two", title: "Two", lastOpenedAt: null }],
  offset: 0, limit: 2, total: 2, unfilteredTotal: 2,
  statusCounts: { all: 2, reading: 2, unread: 0, finished: 0 },
};
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.mocked(api.listBooks).mockResolvedValue(page);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

test("shortcuts use an independent reading query and the active shelf when launching", async () => {
  await act(async () => root.render(<RecentReads bookshelfId="a" />));
  await act(async () => root.render(<RecentReads bookshelfId="b" />));
  expect(api.listBooks).toHaveBeenCalledTimes(1);
  expect(api.listBooks).toHaveBeenCalledWith({
    readStatus: "reading", sort: "lastOpenedAt", direction: "desc", limit: 2,
  });
  expect(document.querySelectorAll("button")).toHaveLength(1);
  document.querySelector("button")?.click();
  expect(openReaderWindow).toHaveBeenCalledWith("one", "shelf=b");
});

test("returning focus refreshes recent reads and hides an empty section", async () => {
  await act(async () => root.render(<RecentReads bookshelfId="all" />));
  expect(document.body.textContent).toContain("One");
  vi.mocked(api.listBooks).mockResolvedValue({ ...page, books: [] });
  await act(async () => { window.dispatchEvent(new Event("focus")); });
  expect(document.querySelector("section")).toBeNull();
});
