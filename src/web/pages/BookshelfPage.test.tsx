// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { ThemeProvider } from "../hooks/use-theme";
import { api } from "../lib/api";
import { BookshelfPage } from "./BookshelfPage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("../hooks/use-toast", () => ({ useToast: () => toast }));
vi.mock("../lib/api", () => ({
  api: {
    getSettings: async () => ({ smtp: { configured: false } }),
    listBookshelves: vi.fn(),
    listBooks: vi.fn(),
    restoreLibraryBackup: vi.fn(),
    importBooks: vi.fn(),
  },
}));

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  vi.mocked(api.listBooks).mockResolvedValue({
    books: [], total: 0, unfilteredTotal: 0, offset: 0, limit: 50,
    statusCounts: { all: 0, unread: 0, reading: 0, finished: 0 },
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

async function showLibrary(count: number, path = "/?shelf=a") {
  vi.mocked(api.listBookshelves).mockResolvedValue({
    bookshelves: [{ id: "a", createdAt: "2026-01-01", name: "Fiction", kindleEmail: null, bookCount: 0 }],
    libraryBookCount: count,
  });
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <ThemeProvider><BookshelfPage /></ThemeProvider>
      </MemoryRouter>,
    );
  });
}

async function pickFiles(selector: string, ...files: File[]) {
  const input = document.querySelector<HTMLInputElement>(selector);
  if (!input) throw new Error("Missing file picker");
  Object.defineProperty(input, "files", { value: files, configurable: true });
  await act(async () => { input.dispatchEvent(new Event("change", { bubbles: true })); });
}

test("first launch offers import and restore without controls for an empty collection", async () => {
  await showLibrary(0);
  expect(document.body.textContent).toContain("Choose EPUBs");
  expect(document.body.textContent).toContain("Restore from backup");
  expect(document.querySelector('#library-search, .sidebar-item-count, [aria-label="Sort books"]')).toBeNull();
  await pickFiles('input[accept^=".zip"]', new File([""], "books.zip"));
  expect(document.body.textContent).toContain("Replace your library with this backup?");
  expect(document.body.textContent).toContain("books.zip");
  expect(api.restoreLibraryBackup).not.toHaveBeenCalled();
});

test("a failed first batch can be retried on the selected shelf", async () => {
  vi.mocked(api.importBooks).mockRejectedValue(new Error("Upload failed"));
  await showLibrary(0);
  const books = [new File([""], "one.epub"), new File([""], "two.epub")];
  for (let i = 0; i < 2; i++) await pickFiles(".first-import input", ...books);
  expect(api.importBooks).toHaveBeenCalledTimes(2);
  expect(api.importBooks).toHaveBeenCalledWith(books, ["a"]);
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Import failed" }));
});

test("an empty shelf in a populated library keeps search and hides setup", async () => {
  await showLibrary(2);
  expect(document.body.textContent).toContain("This shelf is empty");
  expect(document.querySelector("#library-search")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Choose EPUBs|Kindle|Clear filters/);
});

test("an empty search offers a way to clear filters", async () => {
  await showLibrary(2, "/?shelf=a&q=missing");
  expect(document.body.textContent).toContain("No matching books");
  expect(document.body.textContent).toContain("Clear filters");
});

test("shelf navigation and reading status each have one independent selection", async () => {
  await showLibrary(2, "/?shelf=a&q=lost");
  const active = (area: string) =>
    Array.from(document.querySelectorAll(`${area} [aria-pressed=true]`), (el) => el.textContent);
  const click = async (selector: string) => {
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (!button) throw new Error(`Missing ${selector}`);
    await act(async () => button.click());
  };

  expect(active(".bookshelf-sidebar-content")).toEqual(["Fiction0"]);
  await click(".reading-filters button:nth-child(2)");
  await click('.sidebar-item[title="All books"]');
  expect(active(".bookshelf-sidebar-content")).toEqual(["All books2"]);
  expect(active(".reading-filters")).toEqual(["Reading 0"]);
  expect(api.listBooks).toHaveBeenLastCalledWith(
    expect.objectContaining({ query: "lost", readStatus: "reading", bookshelfId: null }),
  );

  await click(".sidebar-toggle");
  expect(document.querySelector(".bookshelf-sidebar-content")).toBeNull();
  expect(document.querySelector('[aria-label="View and density"]')).toBeTruthy();
  await click(".sidebar-toggle");
  expect(active(".bookshelf-sidebar-content")).toEqual(["All books2"]);
  expect(active(".reading-filters")).toEqual(["Reading 0"]);
});
