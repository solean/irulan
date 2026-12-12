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
      getBook: async () => book,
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
  await click('[name="bookshelf_a"]');
  await click(`[name="bookshelf_${id}"]`);
  await click(".inline-actions button");
};
const send = ".send-card-actions button";

test("shows SMTP acceptance with a warning if history could not be updated", async () => {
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
