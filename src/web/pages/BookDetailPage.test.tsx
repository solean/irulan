// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { api } from "../lib/api";
import { BookDetailPage } from "./BookDetailPage";

const toast = vi.hoisted(() => vi.fn());
vi.mock("../hooks/use-toast", () => ({ useToast: () => toast }));
vi.mock("../lib/api", () => {
  const a = { id: "a", name: "First", kindleEmail: "first@example.com" };
  const b = { id: "b", name: "Second", kindleEmail: "second@example.com" };
  const c = { id: "c", name: "Third", kindleEmail: null };
  const book = {
    id: "book", title: "Dune", author: "Frank Herbert", readStatus: "unread",
    sourceFilename: "dune.epub", fileSizeBytes: 42, importedAt: new Date().toISOString(),
    rating: null, bookshelves: [a],
  };
  return {
    api: {
      getBook: async () => ({ ...book, readStatus: "reading" }),
      getReaderProgress: vi.fn().mockResolvedValue(null),
      deleteBook: vi.fn(),
      getSettings: async () => ({ smtp: { configured: true } }),
      getDeliveries: async () => [],
      listBookshelves: async () => ({ bookshelves: [a, b, c] }),
      saveBookBookshelves: async (_id: string, ids: string[]) => ({
        ...book, bookshelves: [a, b, c].filter((shelf) => ids.includes(shelf.id)),
      }),
      sendBook: vi.fn().mockRejectedValue(new Error("Mock transport")),
    },
  };
});

let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/books/book?shelf=a"]}>
        <Routes>
          <Route path="/books/:bookId" element={<BookDetailPage />} />
        </Routes>
      </MemoryRouter>,
    );
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const find = <T extends HTMLElement>(selector: string) => {
  const node = document.querySelector<T>(selector);
  if (!node) throw new Error(`Missing ${selector}`);
  return node;
};
const click = (selector: string) => act(async () => find(selector).click());
const moveTo = async (id: string) => {
  if (find('[aria-controls="delivery-panel"]').getAttribute("aria-expanded") === "true") {
    await click(panel);
  }
  await click('[aria-label="Edit bookshelves"]');
  await click('[name="bookshelf_a"]');
  await click(`[name="bookshelf_${id}"]`);
  await click(".inline-actions button");
  await click(panel);
};
const panel = '[aria-controls="delivery-panel"]';
const send = ".send-card-actions button";

test("shows SMTP acceptance with a warning if history could not be updated", async () => {
  await click(panel);
  const now = new Date().toISOString();
  vi.mocked(api.sendBook).mockResolvedValueOnce({
    id: "receipt", status: "sent", historySaved: false, bookshelfId: "a",
    smtpMessageId: "accepted-id", recipientEmail: "first@example.com",
    createdAt: now, sentAt: now, errorMessage: null,
  });
  await click(send);
  expect(toast).toHaveBeenCalledWith(expect.objectContaining({
    title: "Email accepted", variant: "warning", description: expect.stringContaining("No need to resend"),
  }));
  expect(find(".history-row-sent").textContent).toContain("could not be saved");
});

test("uses the newly saved shelf for both the displayed address and delivery", async () => {
  await click(panel);
  expect(find(".send-recipient-email").textContent).toBe("first@example.com");
  await moveTo("b");
  expect(find(".send-recipient-email").textContent).toBe("second@example.com");
  await click(send);
  expect(api.sendBook).toHaveBeenCalledWith("book", "second@example.com", "b");
});

test("requires an address when the new shelf has none", async () => {
  await moveTo("c");
  expect(find<HTMLInputElement>("#recipient-email").value).toBe("");
  expect(find<HTMLButtonElement>(send).disabled).toBe(true);
  await click(send);
  expect(api.sendBook).not.toHaveBeenCalled();
});

test("keeps an explicitly entered address when moving shelves", async () => {
  await click(panel);
  await click(".send-recipient-edit");
  const input = find<HTMLInputElement>("#recipient-email");
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
    setter?.call(input, "custom@example.com");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await moveTo("b");
  await click(send);
  expect(api.sendBook).toHaveBeenCalledWith("book", "custom@example.com", "b");
});

test("both read actions use the dedicated reader and preserve the shelf", async () => {
  const open = vi.spyOn(window, "open").mockReturnValue(null);
  try {
    expect(find(".detail-actions button").textContent).toBe("Read");
    vi.mocked(api.getReaderProgress).mockResolvedValueOnce({
      sectionHref: "chapter.xhtml", offset: 20, prefix: "", suffix: "", textVersion: 1,
    });
    await act(async () => { window.dispatchEvent(new Event("focus")); });
    expect(find(".detail-actions button").textContent).toBe("Continue reading");
    await click(".detail-actions button");
    await click(".detail-cover-clickable");
    expect(open).toHaveBeenCalledTimes(2);
    for (const [url] of open.mock.calls) expect(url).toBe("/books/book/read?shelf=a&popout=1");
    expect(find("a").getAttribute("href")).toBe("/?shelf=a");
  } finally {
    open.mockRestore();
  }
});

test("delivery opens and closes without sending", async () => {
  expect(find("#delivery-panel").hidden).toBe(true);
  await click(panel);
  expect(find("#delivery-panel").hidden).toBe(false);
  await click('[aria-label="Close delivery"]');
  expect(find("#delivery-panel").hidden).toBe(true);
  expect(api.sendBook).not.toHaveBeenCalled();
});

test("cancelling membership changes restores the saved selection", async () => {
  await click('[aria-label="Edit bookshelves"]');
  await click('[name="bookshelf_b"]');
  await click(".inline-actions button:nth-child(2)");
  await click('[aria-label="Edit bookshelves"]');
  expect(find<HTMLInputElement>('[name="bookshelf_b"]').checked).toBe(false);
});

test("choosing Delete book requires confirmation", async () => {
  await act(async () => {
    find('[aria-label="Book actions"]').dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  await click('[role="menuitem"]');
  expect(find('[role="alertdialog"]').textContent).toContain("Dune");
  expect(api.deleteBook).not.toHaveBeenCalled();
  await click(".confirm-modal-actions button");
  expect(api.deleteBook).not.toHaveBeenCalled();
});
