import { ChevronRight, Plus } from "lucide-react";
import { type FormEvent, Fragment, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import type { BookshelfSummary } from "../../shared/types";
import { ArrowLeftIcon } from "../components/icons";
import { ConfirmModal } from "../components/modals";
import { SettingsSkeleton } from "../components/skeletons";
import { useDocumentTitle } from "../hooks/use-document-title";
import { useToast } from "../hooks/use-toast";
import { api } from "../lib/api";
import { numberFormatter } from "../lib/format";

type Draft = { name: string; kindleEmail: string };
const NEW_SHELF = "new";
const initialDraft = (shelf?: BookshelfSummary): Draft => ({
  name: shelf?.name ?? "",
  kindleEmail: shelf?.kindleEmail ?? "",
});

export const BookshelvesPage = () => {
  useDocumentTitle("Bookshelves — Irulan");
  const toast = useToast();
  const { state } = useLocation();
  const [shelves, setShelves] = useState<BookshelfSummary[]>([]);
  const [configured, setConfigured] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [activeId, setActiveId] = useState<string | null>(state?.addShelf ? NEW_SHELF : null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [pending, setPending] = useState<"save" | "delete" | "test" | null>(null);
  const [feedback, setFeedback] = useState<{ error: boolean; text: string } | null>(null);
  const [removeOpen, setRemoveOpen] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const returnTo = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    Promise.all([api.getSettings(), api.listBookshelves()])
      .then(([settings, list]) => {
        if (!live) return;
        setShelves(list.bookshelves);
        setConfigured(settings.smtp.configured);
      })
      .catch(error => {
        if (live) setLoadError(error instanceof Error ? error.message : "Could not load bookshelves.");
      })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (loading || pending) return;
    if (activeId) {
      nameRef.current?.focus();
    } else if (returnTo.current) {
      document.getElementById(`edit-shelf-${returnTo.current}`)?.focus();
      returnTo.current = null;
    }
  }, [activeId, loading, pending]);

  if (loading) return <SettingsSkeleton />;

  const shelf = shelves.find(item => item.id === activeId);
  const draft = (activeId && drafts[activeId]) || initialDraft(shelf);
  const busy = pending !== null;
  const dirty = (item: BookshelfSummary) => {
    const edit = drafts[item.id];
    return edit && (edit.name.trim() !== item.name || edit.kindleEmail.trim() !== (item.kindleEmail ?? ""));
  };

  function open(id: string) {
    if (id === activeId) {
      nameRef.current?.focus();
      return;
    }
    setFeedback(null);
    setActiveId(id);
  }

  function close(focusId = activeId) {
    if (!activeId) return;
    const remaining = { ...drafts };
    delete remaining[activeId];
    setDrafts(remaining);
    returnTo.current = focusId;
    setActiveId(null);
    setFeedback(null);
  }

  function change(fields: Partial<Draft>) {
    if (!activeId) return;
    setFeedback(null);
    setDrafts(current => ({ ...current, [activeId]: { ...draft, ...fields } }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !activeId) return;
    const name = draft.name.trim();
    const email = draft.kindleEmail.trim() || null;
    if (!name) {
      nameRef.current?.setCustomValidity("Enter a shelf name.");
      nameRef.current?.reportValidity();
      return;
    }
    setPending("save");
    try {
      const saved = shelf
        ? await api.updateBookshelf(shelf.id, name, email)
        : await api.createBookshelf(name, email);
      setShelves(current => shelf
        ? current.map(item => item.id === shelf.id ? saved : item)
        : [...current, saved]);
      close();
      toast({ title: shelf ? "Bookshelf saved" : "Bookshelf created", description: saved.name, variant: "success" });
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Could not save shelf." });
    } finally {
      setPending(null);
    }
  }

  async function remove() {
    if (!shelf || shelves.length <= 1 || busy) return;
    setPending("delete");
    try {
      const deletion = await api.deleteBookshelf(shelf.id);
      setShelves(current => current.filter(item => item.id !== shelf.id));
      close(NEW_SHELF);
      toast({ title: "Bookshelf removed", description: deletion.message, variant: "success" });
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Could not remove shelf." });
    } finally {
      setPending(null);
      setRemoveOpen(false);
    }
  }

  async function sendTest() {
    const recipient = draft.kindleEmail.trim();
    if (busy || !configured || !recipient || !emailRef.current?.reportValidity()) return;
    setPending("test");
    setFeedback(null);
    try {
      await api.sendTestEmail(recipient);
      setFeedback({ error: false, text: `Mail server accepted a test for ${recipient}.` });
    } catch (error) {
      setFeedback({ error: true, text: error instanceof Error ? error.message : "Could not send test email." });
    } finally {
      setPending(null);
    }
  }

  const editor = (
    <form
      aria-label={shelf ? `Edit ${shelf.name}` : "New bookshelf"}
      className="shelf-editor"
      onKeyDown={event => {
        if (event.key === "Escape" && !busy && !removeOpen) close();
      }}
      onSubmit={save}
    >
      <div className="settings-bookshelf-fields">
        <div>
          <Label className="field-label" htmlFor="shelf-name">Shelf name</Label>
          <Input
            autoComplete="off" disabled={busy} id="shelf-name" ref={nameRef} required
            onChange={event => {
              event.currentTarget.setCustomValidity("");
              change({ name: event.currentTarget.value });
            }}
            value={draft.name}
          />
        </div>
        <div>
          <Label className="field-label" htmlFor="shelf-email">Kindle address (optional)</Label>
          <Input
            autoComplete="off" disabled={busy} id="shelf-email" ref={emailRef}
            onChange={event => change({ kindleEmail: event.currentTarget.value })}
            placeholder="name@kindle.com" type="email" value={draft.kindleEmail}
          />
        </div>
      </div>
      <div className="settings-bookshelf-actions">
        <Button disabled={busy || Boolean(shelf && !dirty(shelf))} type="submit">
          {pending === "save" ? "Saving…" : shelf ? "Save changes" : "Create shelf"}
        </Button>
        <Button disabled={busy} onClick={() => close()} type="button" variant="outline">Cancel</Button>
        {configured && draft.kindleEmail.trim() && (
          <Button disabled={busy} onClick={sendTest} type="button" variant="ghost">
            {pending === "test" ? "Sending…" : "Send test email"}
          </Button>
        )}
        {shelf && shelves.length > 1 && (
          <Button className="settings-bookshelf-remove" disabled={busy} onClick={() => setRemoveOpen(true)}
            type="button" variant="destructive">Remove shelf</Button>
        )}
      </div>
      {feedback && <p className={feedback.error ? "inline-error" : "bookshelves-page-note"} role="status">{feedback.text}</p>}
    </form>
  );

  return (
    <div className="page page-narrow shelf-management">
      <Button asChild className="backlink" size="sm" variant="ghost">
        <Link to="/"><ArrowLeftIcon /> Back to bookshelf</Link>
      </Button>
      <div className="section-heading">
        <h2 className="page-title">Bookshelves</h2>
        <Button disabled={busy || Boolean(loadError)} id="edit-shelf-new" onClick={() => open(NEW_SHELF)}
          aria-expanded={activeId === NEW_SHELF} variant="outline">
          <Plus aria-hidden="true" />{drafts[NEW_SHELF] && activeId !== NEW_SHELF ? "Resume new shelf" : "Add shelf"}
        </Button>
      </div>
      <p className="bookshelves-page-note">A book can belong to several shelves with one copy of the file.</p>
      {loadError ? <p className="inline-error">{loadError}</p> : (
        <>
          {activeId === NEW_SHELF && editor}
          <table className="shelf-list">
            <thead><tr>
              <th scope="col">Shelf</th><th scope="col">Books</th><th scope="col">Kindle address</th>
              <th scope="col"><span className="sr-only">Actions</span></th>
            </tr></thead>
            <tbody>
              {shelves.map(item => (
                <Fragment key={item.id}>
                  <tr>
                    <th scope="row">
                      <span title={item.name}>{item.name}</span>
                      {dirty(item) && item.id !== activeId && <small>Unsaved changes</small>}
                    </th>
                    <td>{numberFormatter.format(item.bookCount)}</td>
                    <td><span title={item.kindleEmail ?? undefined}>{item.kindleEmail || "—"}</span></td>
                    <td>
                      <Button aria-expanded={activeId === item.id} aria-label={`Edit ${item.name}`}
                        disabled={busy} id={`edit-shelf-${item.id}`} onClick={() => open(item.id)} size="sm" variant="ghost">
                        Edit <ChevronRight aria-hidden="true" />
                      </Button>
                    </td>
                  </tr>
                  {activeId === item.id && <tr><td colSpan={4}>{editor}</td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table>
          {!configured && <p className="bookshelves-page-note">To send a test email, <Link to="/settings">set up email in Settings</Link>.</p>}
        </>
      )}
      <ConfirmModal
        confirmLabel="Remove shelf"
        description={<><strong>{shelf?.name}</strong> and its Kindle address will be removed. Its books stay in your library.</>}
        destructive eyebrow="Bookshelves"
        onClose={() => setRemoveOpen(false)} onConfirm={remove}
        open={removeOpen} pending={pending === "delete"} pendingLabel="Removing…"
        title="Remove this bookshelf?"
      />
    </div>
  );
};
