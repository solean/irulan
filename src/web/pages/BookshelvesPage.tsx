import type { FormEvent } from "react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Link, useLocation } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Card, } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { BookshelfSummary, SettingsPayload } from "../../shared/types";
import { ArrowLeftIcon } from "../components/icons";
import { ConfirmModal } from "../components/modals";
import { Pill } from "../components/pill";
import { SettingsSkeleton } from "../components/skeletons";
import { useDocumentTitle } from "../hooks/use-document-title";
import { useToast } from "../hooks/use-toast";
import { api } from "../lib/api";
import { numberFormatter } from "../lib/format";


type BookshelfFormState = {
  name: string;
  kindleEmail: string;
};
const toBookshelfFormState = (bookshelf: BookshelfSummary): BookshelfFormState => ({
  name: bookshelf.name,
  kindleEmail: bookshelf.kindleEmail ?? "",
});

const toBookshelfFormMap = (bookshelves: BookshelfSummary[]) =>
  Object.fromEntries(
    bookshelves.map((bookshelf) => [bookshelf.id, toBookshelfFormState(bookshelf)]),
  );
export const BookshelvesPage = () => {
  useDocumentTitle("Bookshelves \u2014 Irulan");
  const toast = useToast();

  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [bookshelves, setBookshelves] = useState<BookshelfSummary[]>([]);
  const [bookshelfForms, setBookshelfForms] = useState<Record<string, BookshelfFormState>>({});
  const [newBookshelf, setNewBookshelf] = useState<BookshelfFormState>({
    name: "",
    kindleEmail: "",
  });
  const [loading, setLoading] = useState(true);
  // Rows present on first render appear with the page; only rows added later
  // (a new shelf) play their entry transition. See .settings-bookshelf-list.
  const [animateEntries, setAnimateEntries] = useState(false);
  useEffect(() => {
    setAnimateEntries(!loading);
  }, [loading]);
  const [savingBookshelfId, setSavingBookshelfId] = useState<string | null>(null);
  const [deletingBookshelfId, setDeletingBookshelfId] = useState<string | null>(null);
  // The target outlives `removeOpen` so the dialog copy holds still while it fades out.
  const [removeTarget, setRemoveTarget] = useState<BookshelfSummary | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const { state } = useLocation();
  const [addingBookshelf, setAddingBookshelf] = useState(state?.addShelf === true);
  const [creatingBookshelf, setCreatingBookshelf] = useState(false);
  const addBookshelfButtonRef = useRef<HTMLButtonElement>(null);
  const newBookshelfNameRef = useRef<HTMLInputElement>(null);
  const [testingBookshelfId, setTestingBookshelfId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadBookshelvesPage = useEffectEvent(async () => {
    setLoading(true);
    setLoadError(null);

    try {
      const [payload, shelfList] = await Promise.all([
        api.getSettings(),
        api.listBookshelves(),
      ]);
      const nextBookshelves = shelfList.bookshelves;
      setSettings(payload);
      setBookshelves(nextBookshelves);
      setBookshelfForms(toBookshelfFormMap(nextBookshelves));
    } catch (requestError) {
      setLoadError(
        requestError instanceof Error ? requestError.message : "Could not load bookshelves.",
      );
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    void loadBookshelvesPage();
  }, []);

  const refreshBookshelves = async () => {
    const { bookshelves: nextBookshelves } = await api.listBookshelves();
    setBookshelves(nextBookshelves);
    setBookshelfForms(toBookshelfFormMap(nextBookshelves));
    return nextBookshelves;
  };

  useEffect(() => {
    if (addingBookshelf && !loading) newBookshelfNameRef.current?.focus();
  }, [addingBookshelf, loading]);

  const closeNewBookshelfForm = () => {
    flushSync(() => {
      setAddingBookshelf(false);
      setNewBookshelf({ name: "", kindleEmail: "" });
    });
    addBookshelfButtonRef.current?.focus();
  };

  const onSaveBookshelf = async (bookshelfId: string) => {
    const form = bookshelfForms[bookshelfId];
    if (!form || savingBookshelfId) return;

    setSavingBookshelfId(bookshelfId);

    try {
      await api.updateBookshelf(bookshelfId, form.name.trim(), form.kindleEmail.trim() || null);
      await refreshBookshelves();
      toast({
        title: "Bookshelf saved",
        variant: "success",
      });
    } catch (requestError) {
      toast({
        title: "Could not save bookshelf",
        description:
          requestError instanceof Error ? requestError.message : "Could not save bookshelf.",
        variant: "error",
      });
    } finally {
      setSavingBookshelfId(null);
    }
  };

  const onCreateBookshelf = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nameInput = newBookshelfNameRef.current;
    if (nameInput && !newBookshelf.name.trim()) {
      nameInput.setCustomValidity("Enter a shelf name.");
      nameInput.reportValidity();
      return;
    }
    setCreatingBookshelf(true);

    try {
      const created = await api.createBookshelf(
        newBookshelf.name.trim(),
        newBookshelf.kindleEmail.trim() || null,
      );
      await refreshBookshelves();
      closeNewBookshelfForm();
      toast({
        title: "Bookshelf created",
        description: `${created.name} is ready.`,
        variant: "success",
      });
    } catch (requestError) {
      toast({
        title: "Could not create bookshelf",
        description:
          requestError instanceof Error ? requestError.message : "Could not create bookshelf.",
        variant: "error",
      });
    } finally {
      setCreatingBookshelf(false);
    }
  };

  const onDeleteBookshelf = async (bookshelf: BookshelfSummary) => {
    if (deletingBookshelfId) return;
    setDeletingBookshelfId(bookshelf.id);

    try {
      const deletion = await api.deleteBookshelf(bookshelf.id);
      await refreshBookshelves();
      toast({
        title: "Bookshelf removed",
        description: deletion.message,
        variant: "success",
      });
    } catch (requestError) {
      toast({
        title: "Could not remove bookshelf",
        description:
          requestError instanceof Error ? requestError.message : "Could not remove bookshelf.",
        variant: "error",
      });
    } finally {
      setDeletingBookshelfId(null);
      setRemoveOpen(false);
    }
  };

  const onSendBookshelfTest = async (bookshelf: BookshelfSummary) => {
    const form = bookshelfForms[bookshelf.id] ?? toBookshelfFormState(bookshelf);
    const recipient = form.kindleEmail.trim();
    if (!recipient) return;

    setTestingBookshelfId(bookshelf.id);

    try {
      await api.sendTestEmail(recipient);
      toast({
        title: "Test email sent",
        description: `SMTP test email sent to ${recipient}.`,
        variant: "success",
      });
    } catch (requestError) {
      toast({
        title: "Could not send test email",
        description:
          requestError instanceof Error
            ? requestError.message
            : "Could not send the test email.",
        variant: "error",
      });
    } finally {
      setTestingBookshelfId(null);
    }
  };

  if (loading && !settings) {
    return <SettingsSkeleton />;
  }

  const smtpConfigured = Boolean(settings?.smtp.configured);
  const isBookshelfDirty = (bookshelf: BookshelfSummary) => {
    const form = bookshelfForms[bookshelf.id];
    if (!form) return false;
    return (
      form.name.trim() !== bookshelf.name ||
      (form.kindleEmail.trim() || null) !== (bookshelf.kindleEmail ?? null)
    );
  };

  return (
    <div className="page page-narrow stack-lg">
      <Button asChild className="backlink" size="sm" variant="ghost">
        <Link to="/">
          <ArrowLeftIcon />
          Back to bookshelf
        </Link>
      </Button>

      {loadError ? <p className="inline-error">{loadError}</p> : null}

      <Card className="panel">
        <div className="stack-xs">
          <div className="section-heading">
            <h2 className="page-title">Bookshelves</h2>
            <Pill>
              {numberFormatter.format(bookshelves.length)}
              {bookshelves.length === 1 ? " shelf" : " shelves"}
            </Pill>
          </div>
          <p className="lede">
            Each bookshelf keeps its own Kindle destination. Books can belong to more than one
            shelf without duplicating the EPUB file.
          </p>
          {!smtpConfigured ? (
            <p className="bookshelves-page-note">
              <Link to="/settings">Configure SMTP</Link> before sending test email from a shelf.
            </p>
          ) : null}
        </div>

        <div className="settings-bookshelf-list" data-animate-entries={animateEntries || undefined}>
          {bookshelves.map((bookshelf) => {
            const form = bookshelfForms[bookshelf.id] ?? toBookshelfFormState(bookshelf);
            const dirty = isBookshelfDirty(bookshelf);
            const saving = savingBookshelfId === bookshelf.id;
            const deleting = deletingBookshelfId === bookshelf.id;
            const testing = testingBookshelfId === bookshelf.id;

            return (
              <form
                className="settings-bookshelf-row"
                key={bookshelf.id}
                onSubmit={(event) => {
                  event.preventDefault();
                  void onSaveBookshelf(bookshelf.id);
                }}
              >
                <div className="settings-bookshelf-fields">
                  <div className="stack-xs">
                    <Label className="field-label" htmlFor={`bookshelf-name-${bookshelf.id}`}>
                      Shelf name
                    </Label>
                    <Input
                      autoComplete="off"
                      id={`bookshelf-name-${bookshelf.id}`}
                      name={`bookshelf_name_${bookshelf.id}`}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setBookshelfForms((current) => ({
                          ...current,
                          [bookshelf.id]: {
                            ...form,
                            name: value,
                          },
                        }));
                      }}
                      spellCheck={false}
                      type="text"
                      value={form.name}
                    />
                  </div>
                  <div className="stack-xs">
                    <Label className="field-label" htmlFor={`bookshelf-kindle-${bookshelf.id}`}>
                      Kindle email
                    </Label>
                    <Input
                      autoComplete="email"
                      id={`bookshelf-kindle-${bookshelf.id}`}
                      name={`bookshelf_kindle_${bookshelf.id}`}
                      onChange={(event) => {
                        const value = event.currentTarget.value;
                        setBookshelfForms((current) => ({
                          ...current,
                          [bookshelf.id]: {
                            ...form,
                            kindleEmail: value,
                          },
                        }));
                      }}
                      placeholder="name@kindle.com"
                      spellCheck={false}
                      type="email"
                      value={form.kindleEmail}
                    />
                  </div>
                </div>
                <div className="settings-bookshelf-meta">
                  <span>
                    {numberFormatter.format(bookshelf.bookCount)}
                    {bookshelf.bookCount === 1 ? " book" : " books"}
                  </span>
                  {!smtpConfigured ? <span>SMTP not configured.</span> : null}
                </div>
                <div className="settings-bookshelf-actions">
                  <Button
                    disabled={!dirty || saving || deleting}
                    type="submit"
                    variant={dirty ? "default" : "outline"}
                  >
                    {saving ? "Saving\u2026" : "Save shelf"}
                  </Button>
                  <Button
                    disabled={
                      testing ||
                      deleting ||
                      !form.kindleEmail.trim() ||
                      !smtpConfigured
                    }
                    onClick={() => {
                      void onSendBookshelfTest(bookshelf);
                    }}
                    type="button"
                    variant="outline"
                  >
                    {testing ? "Sending\u2026" : "Send test email"}
                  </Button>
                  {bookshelves.length > 1 ? (
                    <Button
                      className="settings-bookshelf-remove"
                      disabled={saving || deleting}
                      onClick={() => {
                        setRemoveTarget(bookshelf);
                        setRemoveOpen(true);
                      }}
                      type="button"
                      variant="destructive"
                    >
                      Remove shelf
                    </Button>
                  ) : null}
                </div>
              </form>
            );
          })}

          {addingBookshelf ? (
            <form
              aria-label="New bookshelf"
              className="settings-bookshelf-create"
              onKeyDown={(event) => {
                if (event.key === "Escape" && !creatingBookshelf) closeNewBookshelfForm();
              }}
              onSubmit={onCreateBookshelf}
            >
              <div className="settings-bookshelf-fields">
                <div className="stack-xs">
                  <Label className="field-label" htmlFor="new-bookshelf-name">
                    Shelf name
                  </Label>
                  <Input
                    autoComplete="off"
                    id="new-bookshelf-name"
                    name="new_bookshelf_name"
                    onChange={(event) => {
                      const { value } = event.currentTarget;
                      event.currentTarget.setCustomValidity("");
                      setNewBookshelf((current) => ({ ...current, name: value }));
                    }}
                    ref={newBookshelfNameRef}
                    required
                    spellCheck={false}
                    type="text"
                    value={newBookshelf.name}
                  />
                </div>
                <div className="stack-xs">
                  <Label className="field-label" htmlFor="new-bookshelf-kindle">
                    Kindle email
                  </Label>
                  <Input
                    autoComplete="email"
                    id="new-bookshelf-kindle"
                    name="new_bookshelf_kindle"
                    onChange={(event) => {
                      const value = event.currentTarget.value;
                      setNewBookshelf((current) => ({ ...current, kindleEmail: value }));
                    }}
                    placeholder="name@kindle.com"
                    spellCheck={false}
                    type="email"
                    value={newBookshelf.kindleEmail}
                  />
                </div>
              </div>
              <div className="settings-bookshelf-actions">
                <Button disabled={creatingBookshelf} type="submit">
                  {creatingBookshelf ? "Creating\u2026" : "Create shelf"}
                </Button>
                <Button
                  disabled={creatingBookshelf}
                  onClick={closeNewBookshelfForm}
                  type="button"
                  variant="ghost"
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <Button
              className="settings-bookshelf-add"
              onClick={() => setAddingBookshelf(true)}
              ref={addBookshelfButtonRef}
              type="button"
              variant="outline"
            >
              Add bookshelf
            </Button>
          )}
        </div>
      </Card>

      <ConfirmModal
        confirmLabel="Remove shelf"
        description={
          removeTarget ? (
            <>
              <strong className="font-semibold text-[var(--text-primary)]">{removeTarget.name}</strong>{" "}
              and its Kindle address will be removed. Its books stay in your library.
            </>
          ) : null
        }
        destructive
        eyebrow="Bookshelves"
        onClose={() => setRemoveOpen(false)}
        onConfirm={() => {
          if (removeTarget) void onDeleteBookshelf(removeTarget);
        }}
        open={removeOpen}
        pending={deletingBookshelfId !== null}
        pendingLabel={"Removing\u2026"}
        title="Remove this bookshelf?"
      />
    </div>
  );
};