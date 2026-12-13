// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";

import { createReaderTextRange } from "../../shared/reader-text";
import type { ReaderAnnotation } from "../../shared/types";
import { api } from "../lib/api";
import { ReaderAnnotations } from "./reader-annotations";

vi.mock("../lib/api", () => ({ api: { listReaderAnnotations: vi.fn() } }));

const annotation = (color: ReaderAnnotation["color"], start: number, end: number): ReaderAnnotation => {
  const range = createReaderTextRange("chapter", "Alpha beta gamma", start, end);
  if (!range) throw new Error("Invalid test range");
  return { id: color, bookId: "book", color, range, note: null, createdAt: "", updatedAt: "" };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

test("shares one text walk across colors and resolves fresh nodes after a section replacement", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const highlights = new Map<string, Set<Range>>();
  vi.stubGlobal("CSS", Object.assign(Object.create(CSS), { highlights }));
  vi.stubGlobal("Highlight", class extends Set<Range> {
    constructor(...ranges: Range[]) { super(ranges); }
  });
  vi.mocked(api.listReaderAnnotations).mockResolvedValue([
    annotation("yellow", 0, 5),
    annotation("blue", 6, 10),
    annotation("pink", 11, 16),
  ]);
  const section = document.body.appendChild(document.createElement("article"));
  const readerRootRef = { current: section };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const render = (href: string) => act(async () => {
    root.render(
      <ReaderAnnotations
        bookId="book"
        contentRevision={document.implementation.createHTMLDocument()}
        getSectionLabel={(value) => value}
        onNavigate={vi.fn()}
        onOpenChange={vi.fn()}
        open={false}
        readerRootRef={readerRootRef}
        sectionHref={href}
        viewportRef={readerRootRef}
      />,
    );
  });
  const walker = vi.spyOn(document, "createTreeWalker");
  const walks = () => walker.mock.calls.filter(([node]) => node === section).length;
  const first = (color: string) => highlights.get(`reader-annotation-${color}`)?.values().next().value;
  try {
    section.innerHTML = "Alpha <em>beta</em> gamma";
    await render("chapter");
    expect(walks()).toBe(1);
    expect(first("yellow")?.toString()).toBe("Alpha");
    expect(first("blue")?.toString()).toBe("beta");
    expect(first("pink")?.toString()).toBe("gamma");

    section.innerHTML = "Opening. Alpha <strong>beta</strong>";
    await render("chapter");
    expect(walks()).toBe(2);
    expect(first("blue")?.startContainer).toBe(section.querySelector("strong")?.firstChild);
    expect(first("blue")?.toString()).toBe("beta");
    expect(first("pink")).toBeUndefined();

    await render("unannotated");
    expect(walks()).toBe(2);
    expect(highlights.size).toBe(0);
  } finally {
    await act(async () => root.unmount());
  }
});
