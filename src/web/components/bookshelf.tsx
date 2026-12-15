import type {
  CSSProperties,
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent,
} from "react";
import {
  Link,
  useNavigate,
} from "react-router-dom";

import { Button } from "@/components/ui/button";

import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

import type {
  BookSortKey,
  BookSummary,
  BookshelfSummary,
  ReadStatus,
  SortDirection,
} from "../../shared/types";
import type { BookshelfDensity, BookshelfView } from "../lib/storage";
import {
  formatBytes,
  formatDate,
  formatDisplayTitle,
  formatRelative,
  formatShelfDate,
  numberFormatter,
} from "../lib/format";
import { getBookHref } from "../lib/navigation";
import { navigateWithCoverTransition } from "../lib/view-transition";
import { BookCover, BookMetadataStrip } from "./book";
import {
  Book, BookOpen, Check, ChevronDown, LayoutGrid, LibraryBig, List, Plus, Settings2, SlidersHorizontal, Star,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import {
  MoreIcon,
  SortIcon,
} from "./icons";
import { DropdownMenu } from "radix-ui";
import { RecentReads } from "./recent-reads";
import { ThemeButtons } from "./theme-buttons";

export type ReadStatusFilter = "all" | ReadStatus;
export type BookshelfSortKey = BookSortKey;
export type BookshelfSort = {
  key: BookshelfSortKey;
  direction: SortDirection;
};
export type BookshelfContextMenuState = {
  book: BookSummary;
  x: number;
  y: number;
  /** Requested point relative to the clamped menu, for transform-origin. */
  originX: number;
  originY: number;
};

export const ALL_BOOKSHELVES_ID = "all";
export const DEFAULT_BOOKSHELF_SORT: BookshelfSort = {
  key: "importedAt",
  direction: "desc",
};
export const BOOKSHELF_SORT_OPTIONS: ReadonlyArray<{ value: BookshelfSortKey; label: string }> = [
  { value: "importedAt", label: "Recently added" },
  { value: "lastOpenedAt", label: "Recently opened" },
  { value: "finishedAt", label: "Recently finished" },
  { value: "title", label: "Title" },
  { value: "author", label: "Author" },
  { value: "readStatus", label: "Read status" },
  { value: "rating", label: "Rating" },
  { value: "sourceFilename", label: "Filename" },
  { value: "fileSizeBytes", label: "File size" },
];
const READ_STATUS_FILTER_OPTIONS: ReadonlyArray<{ value: ReadStatusFilter; label: string }> = [
  { value: "all", label: "All" },
  { value: "reading", label: "Reading" },
  { value: "unread", label: "Unread" },
  { value: "finished", label: "Finished" },
];
export const EMPTY_STATUS_COUNTS: Record<ReadStatusFilter, number> = {
  all: 0,
  unread: 0,
  reading: 0,
  finished: 0,
};




export const getDefaultBookshelfSortDirection = (key: BookshelfSortKey): SortDirection =>
  key === "importedAt" ||
  key === "lastOpenedAt" ||
  key === "finishedAt" ||
  key === "fileSizeBytes" ||
  key === "rating"
    ? "desc"
    : "asc";

export const getNextBookshelfSort = (current: BookshelfSort, key: BookshelfSortKey): BookshelfSort => {
  if (current.key === key) {
    return {
      key,
      direction: current.direction === "asc" ? "desc" : "asc",
    };
  }

  return {
    key,
    direction: getDefaultBookshelfSortDirection(key),
  };
};



const getAriaSort = (
  sort: BookshelfSort,
  key: BookshelfSortKey,
): "ascending" | "descending" | "none" =>
  sort.key === key ? (sort.direction === "asc" ? "ascending" : "descending") : "none";

export const getContextMenuPosition = (x: number, y: number) => {
  const padding = 8;
  const menuWidth = 220;
  const menuHeight = 160;
  const maxX = Math.max(padding, window.innerWidth - menuWidth - padding);
  const maxY = Math.max(padding, window.innerHeight - menuHeight - padding);
  const menuX = Math.min(Math.max(padding, x), maxX);
  const menuY = Math.min(Math.max(padding, y), maxY);

  return {
    x: menuX,
    y: menuY,
    originX: Math.min(Math.max(0, x - menuX), menuWidth),
    originY: Math.min(Math.max(0, y - menuY), menuHeight),
  };
};

export const isContextMenuKey = (event: ReactKeyboardEvent<HTMLElement>) =>
  event.key === "ContextMenu" || (event.shiftKey && event.key === "F10");
export const SkeletonLine = ({ className = "" }: { className?: string }) => (
  <Skeleton aria-hidden="true" className={`skeleton-line${className ? ` ${className}` : ""}`} />
);

const ListColumns = ({ showFilename }: { showFilename: boolean }) => (
  <colgroup>
    <col className="books-table-col-title" />
    <col className="books-table-col-author" />
    {showFilename && <col className="books-table-col-file" />}
    <col className="books-table-col-status" />
    <col className="books-table-col-date" />
    <col className="books-table-col-size" />
  </colgroup>
);

export const BookshelfSkeleton = ({ view, showFilename }: { view: BookshelfView; showFilename: boolean }) => {
  if (view === "list") {
    return (
      <section aria-hidden="true" className="books-table-shell books-table-skeleton">
        <Table className="books-table">
          <ListColumns showFilename={showFilename} />
          <TableHeader className="[&_tr]:border-0">
            <TableRow className="books-table-row border-0">
              <TableHead scope="col">Title</TableHead>
              <TableHead scope="col">Author</TableHead>
              {showFilename && <TableHead scope="col">Filename</TableHead>}
              <TableHead scope="col">Status</TableHead>
              <TableHead scope="col">Added</TableHead>
              <TableHead className="books-table-size-cell" scope="col">
                Size
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {Array.from({ length: 6 }, (_, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length skeleton placeholders; position is the only identity
              <TableRow className="books-table-row border-0" key={`bookshelf-list-skeleton-${index}`}>
                <TableCell className="books-table-title-cell">
                  <div className="books-table-title-content">
                    <div className="books-table-cover">
                      <div className="book-cover">
                        <div className="skeleton-block skeleton-cover" />
                      </div>
                    </div>
                    <div className="books-table-title-stack stack-xs">
                      <SkeletonLine className="skeleton-line-title" />
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <SkeletonLine className="skeleton-line-medium" />
                </TableCell>
                <TableCell>
                  <SkeletonLine className="skeleton-line-medium" />
                </TableCell>
                <TableCell>
                  <SkeletonLine className="skeleton-line-medium" />
                </TableCell>
                {showFilename && <TableCell><SkeletonLine className="skeleton-line-medium" /></TableCell>}
                <TableCell className="books-table-size-cell">
                  <SkeletonLine className="skeleton-line-small" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
    );
  }

  return (
    <section aria-hidden="true" className="books-grid books-grid-skeleton">
      {Array.from({ length: 6 }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: fixed-length skeleton placeholders; position is the only identity
        <div className="book-card skeleton-card" key={`bookshelf-grid-skeleton-${index}`}>
          <div className="book-cover">
            <div className="skeleton-block skeleton-cover" />
          </div>
          <div className="book-card-copy stack-xs">
            <SkeletonLine className="skeleton-line-title" />
            <SkeletonLine className="skeleton-line-medium" />
            <SkeletonLine className="skeleton-line-small" />
          </div>
        </div>
      ))}
    </section>
  );
};

type BookshelfBookActionProps = {
  onBookContextKeyDown: (book: BookSummary, event: ReactKeyboardEvent<HTMLElement>) => void;
  onBookContextMenu: (book: BookSummary, event: MouseEvent<HTMLElement>) => void;
};

/** Highest stagger step for freshly imported covers (x40ms in CSS). */
const MAX_REVEAL_STAGGER = 11;

type BookshelfGridProps = {
  books: BookSummary[];
  bookshelfId?: string | null;
  density: BookshelfDensity;
  sortKey: BookshelfSortKey;
  onOpenActionMenu: (book: BookSummary, rect: DOMRect) => void;
  /** Books imported moments ago; their cards rise in, staggered. */
  revealBookIds?: ReadonlySet<string>;
} & BookshelfBookActionProps;

export const BookshelfGrid = ({
  books,
  bookshelfId,
  density,
  sortKey,
  onBookContextKeyDown,
  onBookContextMenu,
  onOpenActionMenu,
  revealBookIds,
}: BookshelfGridProps) => {
  const navigate = useNavigate();
  let revealIndex = 0;

  return (
  <section
    aria-label="Bookshelf grid"
    className={cn("books-grid", `books-grid-${density}`)}
  >
    {books.map((book) => {
      const cardDate =
        sortKey === "finishedAt"
          ? { label: "Finished", value: book.finishedAt }
          : sortKey === "lastOpenedAt"
            ? { label: "Opened", value: book.lastOpenedAt }
            : sortKey === "importedAt"
              ? { label: "Added", value: book.importedAt }
              : null;
      const cardDateRelative = cardDate ? formatRelative(cardDate.value) : null;
      const reading = book.readStatus === "reading";
      const accessibleName = [
        `Open ${book.title} by ${book.author}`,
        reading && "Reading",
        book.rating && `${book.rating} out of 5 stars`,
      ].filter(Boolean).join(", ");
      const displayTitle = formatDisplayTitle(book.title);
      const reveal = revealBookIds?.has(book.id) ?? false;
      // Stagger in grid order, capped so a big import doesn't drag on.
      const revealStyle = reveal
        ? ({ "--reveal-index": Math.min(revealIndex++, MAX_REVEAL_STAGGER) } as CSSProperties)
        : undefined;
      return (
        <div
          className={cn("book-card-shell", reveal && "book-card-shell-new")}
          key={book.id}
          style={revealStyle}
        >
          <Link
            aria-label={accessibleName}
            className="book-card"
            onClick={(event) => {
              const href = getBookHref(book.id, bookshelfId);
              navigateWithCoverTransition(event, book.id, () => navigate(href));
            }}
            onContextMenu={(event) => onBookContextMenu(book, event)}
            onKeyDown={(event) => onBookContextKeyDown(book, event)}
            to={getBookHref(book.id, bookshelfId)}
            title={book.title}
          >
            <BookCover book={book} transitionId={book.id} />
            <div className="book-card-copy stack-xs">
              <div className="book-caption">
                {reading && (
                  <span className="book-reading-mark" title="Reading">
                    <BookOpen aria-hidden="true" size={14} />
                  </span>
                )}
                <strong className="book-title" title={book.title}>{displayTitle}</strong>
                {book.rating !== null && (
                  <span className="book-score" title={`${book.rating} out of 5 stars`}>
                    <Star aria-hidden="true" size={12} fill="currentColor" />{book.rating}
                  </span>
                )}
              </div>
              <span className="book-author" title={book.author}>
                {book.author}
              </span>
              {cardDate && cardDateRelative ? (
                <span className="book-meta" title={formatDate(cardDate.value)}>
                  {`${cardDate.label} ${cardDateRelative}`}
                </span>
              ) : null}
            </div>
          </Link>
          <button
            aria-label={`Actions for ${book.title}`}
            className="book-card-action-trigger"
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
              onOpenActionMenu(book, rect);
            }}
            type="button"
          >
            <MoreIcon />
          </button>
        </div>
      );
    })}
  </section>
  );
};

type BookshelfListProps = {
  showFilename: boolean;
  books: BookSummary[];
  bookshelfId?: string | null;
  density: BookshelfDensity;
  sort: BookshelfSort;
  onChangeSort: (key: BookshelfSortKey) => void;
} & BookshelfBookActionProps;

const BookshelfSortButton = ({
  label,
  sortKey,
  sort,
  onChangeSort,
}: {
  label: string;
  sortKey: BookshelfSortKey;
  sort: BookshelfSort;
  onChangeSort: (key: BookshelfSortKey) => void;
}) => {
  const isActive = sort.key === sortKey;

  return (
    <button
      className={cn("books-table-sort-button", isActive && "active")}
      onClick={() => onChangeSort(sortKey)}
      title={`Sort by ${label}`}
      type="button"
    >
      <span>{label}</span>
      <SortIcon active={isActive} direction={sort.direction} />
    </button>
  );
};

export const BookshelfList = ({
  showFilename,
  books,
  bookshelfId,
  density,
  sort,
  onBookContextKeyDown,
  onBookContextMenu,
  onChangeSort,
}: BookshelfListProps) => {
  const navigate = useNavigate();
  // One date column that follows the active date sort, so a list ordered by
  // "Recently opened" shows the dates it is ordered by.
  const dateKey =
    sort.key === "finishedAt" || sort.key === "lastOpenedAt" ? sort.key : "importedAt";

  return (
    <section
      aria-label="Bookshelf list"
      className={cn("books-table-shell", `books-table-shell-${density}`)}
    >
      <Table className={cn("books-table", `books-table-${density}`)}>
        <ListColumns showFilename={showFilename} />
        <TableHeader className="[&_tr]:border-0">
          <TableRow className="books-table-row border-0">
            <TableHead aria-sort={getAriaSort(sort, "title")} scope="col">
              <BookshelfSortButton
                label="Title"
                onChangeSort={onChangeSort}
                sort={sort}
                sortKey="title"
              />
            </TableHead>
            <TableHead aria-sort={getAriaSort(sort, "author")} scope="col">
              <BookshelfSortButton
                label="Author"
                onChangeSort={onChangeSort}
                sort={sort}
                sortKey="author"
              />
            </TableHead>
            {showFilename && (
              <TableHead aria-sort={getAriaSort(sort, "sourceFilename")} scope="col">
                <BookshelfSortButton label="Filename" onChangeSort={onChangeSort} sort={sort} sortKey="sourceFilename" />
              </TableHead>
            )}
            <TableHead aria-sort={getAriaSort(sort, "readStatus")} scope="col">
              <BookshelfSortButton label="Status" onChangeSort={onChangeSort} sort={sort} sortKey="readStatus" />
            </TableHead>
            <TableHead aria-sort={getAriaSort(sort, dateKey)} scope="col">
              <BookshelfSortButton
                label={
                  dateKey === "finishedAt"
                    ? "Finished"
                    : dateKey === "lastOpenedAt"
                      ? "Opened"
                      : "Added"
                }
                onChangeSort={onChangeSort}
                sort={sort}
                sortKey={dateKey}
              />
            </TableHead>
            <TableHead
              aria-sort={getAriaSort(sort, "fileSizeBytes")}
              className="books-table-size-cell"
              scope="col"
            >
              <BookshelfSortButton
                label="Size"
                onChangeSort={onChangeSort}
                sort={sort}
                sortKey="fileSizeBytes"
              />
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {books.map((book) => (
            <TableRow
              className="books-table-row books-table-row-clickable border-0"
              key={book.id}
              onClick={(event) => {
                if ((event.target as HTMLElement).closest("a, button")) return;
                navigate(getBookHref(book.id, bookshelfId));
              }}
              onContextMenu={(event) => onBookContextMenu(book, event)}
            >
              <TableCell className="books-table-title-cell">
                <div className="books-table-title-content">
                  <Link
                    aria-label={`Open ${book.title}`}
                    className="books-table-cover"
                    onKeyDown={(event) => onBookContextKeyDown(book, event)}
                    to={getBookHref(book.id, bookshelfId)}
                  >
                    <BookCover book={book} />
                  </Link>
                  <div className="books-table-title-stack">
                    <Link
                      className="books-table-title-link"
                      onKeyDown={(event) => onBookContextKeyDown(book, event)}
                      title={book.title}
                      to={getBookHref(book.id, bookshelfId)}
                    >
                      {formatDisplayTitle(book.title)}
                    </Link>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <span className="books-table-text" title={book.author}>
                  {book.author}
                </span>
              </TableCell>
              {showFilename && (
                <TableCell>
                  <span className="books-table-text" title={book.sourceFilename}>{book.sourceFilename}</span>
                </TableCell>
              )}
              <TableCell><BookMetadataStrip book={book} filledStarsOnly plainStatus /></TableCell>
              <TableCell>
                <span className="books-table-date" title={formatDate(book[dateKey])}>
                  {formatShelfDate(book[dateKey])}
                </span>
              </TableCell>
              <TableCell className="books-table-size-cell">
                <span className="books-table-text">{formatBytes(book.fileSizeBytes)}</span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </section>
  );
};

type BookshelfSidebarProps = {
  activeBookshelfId: string | null;
  bookshelves: BookshelfSummary[];
  libraryBookCount: number;
  minimized: boolean;
  onSelectBookshelf: (bookshelfId: string) => void;
  onToggleMinimized: () => void;
};

export function BookshelfSidebar({
  activeBookshelfId,
  bookshelves,
  libraryBookCount,
  minimized,
  onSelectBookshelf,
  onToggleMinimized,
}: BookshelfSidebarProps) {
  const renderShelf = (id: string, name: string, count: number, email?: string | null) => (
    <button
      aria-pressed={activeBookshelfId === id}
      className="sidebar-item"
      key={id}
      onClick={() => onSelectBookshelf(id)}
      title={email ? `${name} · ${email}` : name}
      type="button"
    >
      {id === ALL_BOOKSHELVES_ID ? <LibraryBig aria-hidden="true" /> : <Book aria-hidden="true" />}
      <span className="sidebar-item-name">{name}</span>
      {libraryBookCount > 0 && <span className="sidebar-item-count">{numberFormatter.format(count)}</span>}
    </button>
  );

  return (
    <aside aria-label="Library navigation" className="bookshelf-sidebar">
      <div className="bookshelf-sidebar-header">
        {!minimized && <span className="main-header-brand-name">irulan</span>}
        <Button
          aria-expanded={!minimized}
          aria-label={minimized ? "Expand sidebar" : "Minimize sidebar"}
          className="sidebar-toggle"
          onClick={onToggleMinimized}
          size="icon-sm"
          title={minimized ? "Expand sidebar" : "Minimize sidebar"}
          type="button"
          variant="ghost"
        >
          {minimized ? <PanelLeftOpen aria-hidden="true" /> : <PanelLeftClose aria-hidden="true" />}
        </Button>
      </div>
      {!minimized && (
        <>
          <div className="bookshelf-sidebar-content">
            {renderShelf(ALL_BOOKSHELVES_ID, "All books", libraryBookCount)}
            <div className="sidebar-section-title">
              Bookshelves
              <Button asChild size="icon-sm" variant="ghost">
                <Link aria-label="Add shelf" state={{ addShelf: true }} title="Add shelf" to="/bookshelves">
                  <Plus aria-hidden="true" />
                </Link>
              </Button>
            </div>
            {bookshelves.map((shelf) => renderShelf(shelf.id, shelf.name, shelf.bookCount, shelf.kindleEmail))}
          </div>
          {libraryBookCount > 0 && (
            <RecentReads key={libraryBookCount} bookshelfId={activeBookshelfId} />
          )}
          <footer className="sidebar-footer">
            <Link className="sidebar-item" to="/bookshelves">
              <SlidersHorizontal aria-hidden="true" /> Manage shelves
            </Link>
            <div className="sidebar-settings">
              <Link className="sidebar-item" to="/settings"><Settings2 aria-hidden="true" /> Settings</Link>
              <ThemeButtons />
            </div>
          </footer>
        </>
      )}
    </aside>
  );
}

export function ReadingFilters({ status, counts, onChange }: {
  status: ReadStatusFilter;
  counts: Record<ReadStatusFilter, number>;
  onChange: (status: ReadStatusFilter) => void;
}) {
  return (
    <div aria-label="Reading status" className="reading-filters" role="group">
      {READ_STATUS_FILTER_OPTIONS.map(({ value, label }) => (
        <button
          aria-pressed={status === value}
          key={value}
          onClick={() => onChange(value)}
          type="button"
        >
          {label} <span>{numberFormatter.format(counts[value])}</span>
        </button>
      ))}
    </div>
  );
}

function ViewOption({ value, label }: { value: string; label: string }) {
  return (
    <DropdownMenu.RadioItem className="overflow-menu-item" value={value}>
      {label}
      <DropdownMenu.ItemIndicator><Check aria-hidden="true" size={15} /></DropdownMenu.ItemIndicator>
    </DropdownMenu.RadioItem>
  );
}

export function BookshelfViewMenu({
  view, density, onChangeView, onChangeDensity, showFilename, onChangeFilename,
}: {
  showFilename: boolean;
  onChangeFilename: (show: boolean) => void;
  view: BookshelfView;
  density: BookshelfDensity;
  onChangeView: (view: BookshelfView) => void;
  onChangeDensity: (density: BookshelfDensity) => void;
}) {
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button aria-label="View and density" title="View and density" type="button" variant="ghost">
          {view === "grid" ? <LayoutGrid aria-hidden="true" /> : <List aria-hidden="true" />}
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content align="end" className="overflow-menu-popover library-view-menu" sideOffset={6}>
          <DropdownMenu.Label>View</DropdownMenu.Label>
          <DropdownMenu.RadioGroup aria-label="View" value={view} onValueChange={(value) => onChangeView(value as BookshelfView)}>
            <ViewOption label="Grid" value="grid" />
            <ViewOption label="List" value="list" />
          </DropdownMenu.RadioGroup>
          <DropdownMenu.Separator className="app-menu-separator" />
          <DropdownMenu.Label>Density</DropdownMenu.Label>
          <DropdownMenu.RadioGroup aria-label="Density" value={density} onValueChange={(value) => onChangeDensity(value as BookshelfDensity)}>
            <ViewOption label="Comfortable" value="comfortable" />
            <ViewOption label="Compact" value="compact" />
          </DropdownMenu.RadioGroup>
          {view === "list" && (
            <>
              <DropdownMenu.Separator className="app-menu-separator" />
              <DropdownMenu.CheckboxItem className="overflow-menu-item"
                checked={showFilename} onCheckedChange={onChangeFilename}>
                Show filename
                <DropdownMenu.ItemIndicator><Check aria-hidden="true" size={15} /></DropdownMenu.ItemIndicator>
              </DropdownMenu.CheckboxItem>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
