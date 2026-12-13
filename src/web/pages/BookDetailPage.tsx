import type { FormEvent } from "react";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { BookOpen, ChevronDown, Copy, Ellipsis, Folder, Pencil, X } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import type {
  BookDetail,
  BookshelfSummary,
  DeliveryRecord,
  SettingsPayload,
  UpdateBookMetadataPayload,
} from "../../shared/types";
import {
  BookCover,
  BookMetadataEditor,
  DrawnCheck,
  FinishCelebration,
} from "../components/book";
import { ArrowLeftIcon } from "../components/icons";
import { DeleteBookModal } from "../components/modals";
import { BookDetailSkeleton } from "../components/skeletons";
import { useDocumentTitle } from "../hooks/use-document-title";
import { useToast } from "../hooks/use-toast";
import { api } from "../lib/api";
import { loadReaderProgress } from "../lib/reader-progress";
import { formatBytes, formatDate, formatRelative } from "../lib/format";
import {
  getBookshelfHref,
  getReaderSearch,
  openReaderWindow,
} from "../lib/navigation";
import { deliveryAcceptedToast, DELIVERY_STATUS_PILLS } from "../lib/status";
import { navigateWithCoverTransition } from "../lib/view-transition";

const SENT_LABEL_MS = 1800;

/**
 * Send button text. All three labels share one grid cell so the button keeps
 * the width of the widest and swaps crossfade in place; only the active one is
 * exposed to assistive tech.
 */
const SendButtonLabel = ({ state }: { state: "idle" | "sending" | "sent" }) => (
  <span className="send-label">
    <span aria-hidden={state !== "idle"} className="send-label-item" data-active={state === "idle"}>
      Send EPUB
    </span>
    <span aria-hidden={state !== "sending"} className="send-label-item" data-active={state === "sending"}>
      Sending{"\u2026"}
    </span>
    <span aria-hidden={state !== "sent"} className="send-label-item" data-active={state === "sent"}>
      <DrawnCheck draw={state === "sent"} />
      Accepted
    </span>
  </span>
);

export const BookDetailPage = () => {
  const { bookId = "" } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const toast = useToast();

  const [book, setBook] = useState<BookDetail | null>(null);
  const [deliveries, setDeliveries] = useState<DeliveryRecord[]>([]);
  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [bookshelves, setBookshelves] = useState<BookshelfSummary[]>([]);
  const [bookShelfIdsDraft, setBookShelfIdsDraft] = useState<string[]>([]);
  // Only a deliberate edit should outlive a change of shelf.
  const [recipientOverride, setRecipientOverride] = useState<string | null>(null);
  const [editingRecipient, setEditingRecipient] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  // After a successful send the button reads "Sent" briefly, and the new
  // history row (matched by id) plays its entry transition.
  const [showSent, setShowSent] = useState(false);
  const [justSentDeliveryId, setJustSentDeliveryId] = useState<string | null>(null);
  useEffect(() => {
    if (!showSent) return;
    const timer = window.setTimeout(() => setShowSent(false), SENT_LABEL_MS);
    return () => window.clearTimeout(timer);
  }, [showSent]);
  const [savingBookShelves, setSavingBookShelves] = useState(false);
  const [savingMetadata, setSavingMetadata] = useState(false);
  // Bumped when a save confirms the move into "finished"; keys the one-shot
  // cover celebration so each confirmation replays it.
  const [finishCelebration, setFinishCelebration] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [hasProgress, setHasProgress] = useState(false);
  const [showDelivery, setShowDelivery] = useState(false);
  const [editingShelves, setEditingShelves] = useState(false);
  const deliveryTrigger = useRef<HTMLButtonElement>(null);
  const shelfTrigger = useRef<HTMLButtonElement>(null);

  useDocumentTitle(book?.title ? `${book.title} — Irulan` : "Irulan");

  const historyRef = useRef<HTMLDivElement | null>(null);

  const loadBook = useEffectEvent(async () => {
    setLoading(true);
    setError(null);

    try {
      const [nextBook, nextDeliveries, nextSettings, shelfList] = await Promise.all([
        api.getBook(bookId),
        api.getDeliveries(bookId),
        api.getSettings(),
        api.listBookshelves(),
      ]);

      setBook(nextBook);
      setDeliveries(nextDeliveries);
      setSettings(nextSettings);
      setBookshelves(shelfList.bookshelves);
      setBookShelfIdsDraft(nextBook.bookshelves.map((bookshelf) => bookshelf.id));
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Could not load the book.");
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    setBook(null);
    setDeliveries([]);
    setSettings(null);
    setBookshelves([]);
    setBookShelfIdsDraft([]);
    setRecipientOverride(null);
    setEditingRecipient(false);
    setSavingBookShelves(false);
    setSavingMetadata(false);
    setMetadataError(null);
    setDeleteError(null);
    setIsDeleteModalOpen(false);
    setShowDelivery(false);
    setEditingShelves(false);
    setShowSent(false);
    setJustSentDeliveryId(null);
    setCopyState("idle");
    void loadBook();
  }, [bookId, searchParams]);

  useEffect(() => {
    // The dedicated reader can advance while the detail window stays mounted.
    let active = true;
    const refresh = async () => {
      const progress = await loadReaderProgress(bookId).catch(() => null);
      if (active) setHasProgress(Boolean(progress));
    };
    setHasProgress(false);
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [bookId]);

  const requestedShelfId = searchParams.get("shelf");
  const activeBookBookshelf =
    book?.bookshelves.find((bookshelf) => bookshelf.id === requestedShelfId) ??
    book?.bookshelves[0] ??
    null;
  const defaultEmail = activeBookBookshelf?.kindleEmail?.trim() ?? "";
  const recipientEmail = recipientOverride ?? defaultEmail;
  const trimmedRecipient = recipientEmail.trim();
  const smtpReady = Boolean(settings?.smtp.configured);
  const sendDisabled = !showDelivery || sending || savingBookShelves || !smtpReady || !trimmedRecipient;

  const onSend = async (event?: FormEvent<HTMLFormElement>) => {
    event?.preventDefault();
    if (sendDisabled || !book) return;

    setShowSent(false);
    setSending(true);
    setError(null);

    try {
      const delivery = await api.sendBook(book.id, trimmedRecipient, activeBookBookshelf?.id ?? null);
      setDeliveries((current) => [delivery, ...current]);
      setJustSentDeliveryId(delivery.id);
      setShowSent(true);
      toast(deliveryAcceptedToast(delivery));
      setEditingRecipient(false);
      window.requestAnimationFrame(() => {
        historyRef.current?.scrollIntoView({ block: "nearest" });
      });
    } catch (requestError) {
      toast({
        title: "Send failed",
        description: requestError instanceof Error ? requestError.message : "Send failed.",
        variant: "error",
      });
    } finally {
      setSending(false);
    }
  };

  const onDelete = async () => {
    if (!book) return;

    setDeleting(true);
    setDeleteError(null);

    try {
      const deletion = await api.deleteBook(book.id);
      setIsDeleteModalOpen(false);
      navigate(backHref, {
        replace: true,
        state: { message: deletion.message },
      });
    } catch (requestError) {
      setDeleteError(requestError instanceof Error ? requestError.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  };

  const onCopyFilename = async () => {
    if (!book) return;
    try {
      await navigator.clipboard.writeText(book.sourceFilename);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
    window.setTimeout(() => setCopyState("idle"), 1800);
  };

  const onShowBookFile = async () => {
    if (!book) return;
    const bridge = typeof window !== "undefined" ? window.irulan : undefined;
    if (!bridge?.showBookFile) return;

    try {
      await bridge.showBookFile(book.id);
    } catch (requestError) {
      toast({
        title: "Could not open Finder",
        description:
          requestError instanceof Error
            ? requestError.message
            : "The EPUB file could not be revealed.",
        variant: "error",
      });
    }
  };

  const onToggleBookShelf = (bookshelfId: string) => {
    setBookShelfIdsDraft((current) =>
      current.includes(bookshelfId)
        ? current.filter((id) => id !== bookshelfId)
        : [...current, bookshelfId],
    );
  };

  const onSaveBookShelves = async () => {
    if (!book || savingBookShelves) return;

    if (bookShelfIdsDraft.length === 0) {
      toast({
        title: "Choose a bookshelf",
        description: "A book needs to belong to at least one bookshelf.",
        variant: "error",
      });
      return;
    }

    setSavingBookShelves(true);

    try {
      const updatedBook = await api.saveBookBookshelves(book.id, bookShelfIdsDraft);
      setBook(updatedBook);
      setBookShelfIdsDraft(updatedBook.bookshelves.map((bookshelf) => bookshelf.id));
      setEditingShelves(false);
      window.requestAnimationFrame(() => shelfTrigger.current?.focus());
      toast({
        title: "Bookshelves updated",
        description: `${updatedBook.title} shelf membership saved.`,
        variant: "success",
      });
    } catch (requestError) {
      toast({
        title: "Could not update bookshelves",
        description:
          requestError instanceof Error
            ? requestError.message
            : "Could not update bookshelves.",
        variant: "error",
      });
    } finally {
      setSavingBookShelves(false);
    }
  };

  const onSaveBookMetadata = async (metadata: UpdateBookMetadataPayload) => {
    if (!book || savingMetadata) return;

    const nextReadStatus = metadata.readStatus ?? book.readStatus;
    const nextRating = metadata.rating === undefined ? book.rating : metadata.rating;
    if (nextReadStatus === book.readStatus && nextRating === book.rating) return;

    const previousBook = book;
    setBook({
      ...book,
      readStatus: nextReadStatus,
      rating: nextRating,
    });
    setSavingMetadata(true);
    setMetadataError(null);

    try {
      const saved = await api.saveBookMetadata(book.id, metadata);
      setBook(saved);
      if (previousBook.readStatus !== "finished" && saved.readStatus === "finished") {
        setFinishCelebration((count) => count + 1);
      }
    } catch (requestError) {
      setBook(previousBook);
      const message =
        requestError instanceof Error ? requestError.message : "Could not save metadata.";
      setMetadataError(message);
      toast({
        title: "Could not save metadata",
        description: message,
        variant: "error",
      });
    } finally {
      setSavingMetadata(false);
    }
  };

  if (loading && !book) {
    return <BookDetailSkeleton />;
  }

  if (!book) {
    return (
      <div className="page page-narrow stack-lg">
        <div className="detail-page-header">
          <Button asChild className="backlink" size="sm" variant="ghost">
            <Link to={getBookshelfHref(searchParams.get("shelf"))}>
              <ArrowLeftIcon />
              Bookshelf
            </Link>
          </Button>
        </div>
        <section className="empty-state stack-sm">
          <h2>Book unavailable</h2>
          <p>{error ?? "This record could not be loaded."}</p>
        </section>
      </div>
    );
  }

  const navigationBookshelfId = requestedShelfId ?? activeBookBookshelf?.id ?? null;
  const backHref = getBookshelfHref(navigationBookshelfId);
  const hasDefaultEmail = defaultEmail.length > 0;
  const recipientMatchesDefault =
    hasDefaultEmail && trimmedRecipient === defaultEmail;
  const bookShelfMembershipDirty =
    bookShelfIdsDraft.length !== book.bookshelves.length ||
    bookShelfIdsDraft.some((id) => !book.bookshelves.some((bookshelf) => bookshelf.id === id));
  const readLabel = book.readStatus === "reading" && hasProgress ? "Continue reading" : "Read";
  const read = () => openReaderWindow(book.id, getReaderSearch(navigationBookshelfId));
  const showRecipientForm = editingRecipient || !trimmedRecipient;
  const closeDelivery = () => {
    setShowDelivery(false);
    deliveryTrigger.current?.focus();
  };
  const cancelShelfEdit = () => {
    setBookShelfIdsDraft(book.bookshelves.map((shelf) => shelf.id));
    setEditingShelves(false);
    shelfTrigger.current?.focus();
  };

  return (
    <div className="page page-narrow">
      <DeleteBookModal
        bookTitle={book.title}
        deleting={deleting}
        error={deleteError}
        onClose={() => setIsDeleteModalOpen(false)}
        onConfirm={onDelete}
        open={isDeleteModalOpen}
      />
      <div className="detail-page-header">
        <Button asChild className="backlink" size="sm" variant="ghost">
          <Link
            onClick={(event) => navigateWithCoverTransition(event, book.id, () => navigate(backHref))}
            to={backHref}
          >
            <ArrowLeftIcon />
            {bookshelves.find((shelf) => shelf.id === navigationBookshelfId)?.name ?? "Bookshelf"}
          </Link>
        </Button>
        <DropdownMenu.Root>
          <DropdownMenu.Trigger asChild>
            <Button aria-label="Book actions" size="icon" variant="ghost"><Ellipsis /></Button>
          </DropdownMenu.Trigger>
          <DropdownMenu.Portal>
            <DropdownMenu.Content align="end" className="overflow-menu-popover" sideOffset={4}>
              <DropdownMenu.Item
                className="overflow-menu-item destructive"
                disabled={sending || deleting || savingBookShelves || savingMetadata}
                onSelect={() => {
                  setDeleteError(null);
                  setIsDeleteModalOpen(true);
                }}
              >
                Delete book
              </DropdownMenu.Item>
            </DropdownMenu.Content>
          </DropdownMenu.Portal>
        </DropdownMenu.Root>
      </div>

      <section className="detail-hero">
        <button
          aria-label={`${readLabel} ${book.title}`}
          className="detail-cover-clickable"
          onClick={read}
          type="button"
        >
          <BookCover book={book} large transitionId={book.id} />
          {finishCelebration > 0 ? <FinishCelebration key={finishCelebration} /> : null}
        </button>

        <div className="detail-identity">
          <h2 className="detail-title">{book.title}</h2>
          <p className="detail-author-large">{book.author}</p>
          <div className="detail-actions">
            <Button onClick={read} size="lg"><BookOpen />{readLabel}</Button>
            <Button
              aria-expanded={showDelivery}
              aria-controls="delivery-panel"
              onClick={() => setShowDelivery(!showDelivery)}
              ref={deliveryTrigger}
              size="lg"
              variant="outline"
            >
              Send to Kindle <ChevronDown />
            </Button>
          </div>

          <section
            aria-label="Send to Kindle"
            hidden={!showDelivery}
            id="delivery-panel"
            onKeyDown={(event) => {
              if (event.key === "Escape") closeDelivery();
            }}
          >
            <div className="detail-page-header">
              <h3>Recipient</h3>
              <Button aria-label="Close delivery" onClick={closeDelivery} size="icon" variant="ghost">
                <X />
              </Button>
            </div>
            <form onSubmit={onSend}>
              {showRecipientForm ? (
                <div className="send-recipient-form">
                  <Label className="sr-only" htmlFor="recipient-email">Kindle address</Label>
                  <Input
                    autoComplete="email"
                    disabled={sending}
                    id="recipient-email"
                    name="recipient_email"
                    onChange={(event) => {
                      setEditingRecipient(true);
                      setRecipientOverride(event.currentTarget.value);
                    }}
                    placeholder="yourname@kindle.com"
                    required
                    spellCheck={false}
                    type="email"
                    value={recipientEmail}
                  />
                  {hasDefaultEmail ? (
                    <Button
                      disabled={sending}
                      onClick={() => {
                        setRecipientOverride(null);
                        setEditingRecipient(false);
                      }}
                      size="sm" type="button" variant="ghost"
                    >
                      {recipientMatchesDefault ? "Cancel" : "Use shelf"}
                    </Button>
                  ) : null}
                </div>
              ) : (
                <div className="send-recipient-display">
                  <div>
                    <strong className="send-recipient-email">{trimmedRecipient}</strong>
                    {recipientMatchesDefault ? <p>From {activeBookBookshelf?.name}</p> : null}
                  </div>
                  <Button
                    className="send-recipient-edit"
                    disabled={sending}
                    onClick={() => setEditingRecipient(true)}
                    size="sm" type="button" variant="ghost"
                  >
                    Change
                  </Button>
                </div>
              )}
              <div className="send-card-actions">
                {smtpReady ? (
                  <Button disabled={sendDisabled} type="submit">
                    <SendButtonLabel state={sending ? "sending" : showSent ? "sent" : "idle"} />
                  </Button>
                ) : (
                  <Button asChild><Link to="/settings">Set up email</Link></Button>
                )}
                {!hasDefaultEmail ? (
                  <Button asChild variant="ghost"><Link to="/bookshelves">Set shelf address</Link></Button>
                ) : null}
              </div>
            </form>
            <div ref={historyRef} className="delivery-history">
              <h3>Delivery history</h3>
              {deliveries.length === 0 ? (
                <p>No delivery attempts yet.</p>
              ) : (
                <div className="history-list">
                  {deliveries.map((delivery) => {
                    const sentAt = delivery.sentAt ?? delivery.createdAt;
                    const shelf = bookshelves.find((item) => item.id === delivery.bookshelfId);
                    return (
                      <article
                        className={cn("history-row", `history-row-${delivery.status}`,
                          delivery.id === justSentDeliveryId && "history-row-new")}
                        key={delivery.id}
                      >
                        <div className="history-row-main">
                          <strong>{delivery.status === "sent"
                            ? "Accepted by mail server"
                            : DELIVERY_STATUS_PILLS[delivery.status].label}</strong>
                          <span title={formatDate(sentAt)}>{formatRelative(sentAt) ?? formatDate(sentAt)}</span>
                        </div>
                        <p>{shelf ? `${shelf.name} · ` : ""}{delivery.recipientEmail}</p>
                        {delivery.historySaved === false ? (
                          <p>Delivery history could not be saved. No need to resend.</p>
                        ) : null}
                        {delivery.errorMessage ? <p className="inline-error">{delivery.errorMessage}</p> : null}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          <div hidden={showDelivery} className="detail-facts">
            <BookMetadataEditor
              book={book}
              error={metadataError}
              onChange={onSaveBookMetadata}
              saving={savingMetadata || savingBookShelves}
            />
            <div className="detail-row">
              <span>Bookshelves</span>
              <div>
                <Button
                  aria-label="Edit bookshelves"
                  aria-expanded={editingShelves}
                  className="edit-membership"
                  disabled={savingBookShelves || sending}
                  onClick={() => editingShelves ? cancelShelfEdit() : setEditingShelves(true)}
                  ref={shelfTrigger}
                  variant="ghost"
                >
                  {book.bookshelves.map((shelf) => shelf.name).join(", ") || "Choose shelves"}
                  <Pencil />
                </Button>
                {editingShelves ? (
                  <div className="bookshelf-membership-list">
                    {bookshelves.map((shelf) => (
                      <label className="bookshelf-membership-row" key={shelf.id}>
                        <input
                          checked={bookShelfIdsDraft.includes(shelf.id)}
                          disabled={savingBookShelves}
                          name={`bookshelf_${shelf.id}`}
                          onChange={() => onToggleBookShelf(shelf.id)}
                          type="checkbox"
                        />
                        {shelf.name}
                      </label>
                    ))}
                    <div className="inline-actions">
                      <Button
                        disabled={!bookShelfMembershipDirty || savingBookShelves || savingMetadata || sending}
                        onClick={onSaveBookShelves}
                        size="sm"
                      >
                        {savingBookShelves ? "Saving…" : "Save bookshelves"}
                      </Button>
                      <Button disabled={savingBookShelves} onClick={cancelShelfEdit} size="sm" variant="ghost">
                        Cancel
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link to="/bookshelves">Manage shelves</Link>
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
            {book.finishedAt ? (
              <div className="detail-row"><span>Finished</span>{formatDate(book.finishedAt)}</div>
            ) : null}
            {book.lastOpenedAt ? (
              <div className="detail-row">
                <span>Last opened</span>
                <time dateTime={book.lastOpenedAt} title={formatDate(book.lastOpenedAt)}>
                  {formatRelative(book.lastOpenedAt) ?? formatDate(book.lastOpenedAt)}
                </time>
              </div>
            ) : null}
            <div className="detail-row"><span>Added</span>{formatDate(book.importedAt)}</div>
            <div className="detail-row">
              <span>File</span>
              <div className="detail-file">
                <span>{book.sourceFilename} · {formatBytes(book.fileSizeBytes)}</span>
                <Button aria-label="Copy filename" onClick={onCopyFilename} size="icon-sm" title="Copy filename" variant="ghost">
                  <Copy />
                </Button>
                {window.irulan?.showBookFile ? (
                  <Button aria-label="Show in Finder" onClick={onShowBookFile} size="icon-sm" title="Show in Finder" variant="ghost">
                    <Folder />
                  </Button>
                ) : null}
                <span aria-live="polite">{copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : ""}</span>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
