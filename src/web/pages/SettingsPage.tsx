import { ChevronRight, Download, ExternalLink, RotateCcw } from "lucide-react";
import type { FormEvent } from "react";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import { Link, useLocation } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { ThemeButtons } from "../components/theme-buttons";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { Label } from "@/components/ui/label";

import type {
  BookshelfSummary,
  SettingsPayload,
} from "../../shared/types";
import { ArrowLeftIcon } from "../components/icons";
import { useLibraryRestore } from "../hooks/use-library-restore";
import { scrollContentToTop } from "../lib/navigation";
import { SettingsSkeleton } from "../components/skeletons";
import { useDocumentTitle } from "../hooks/use-document-title";
import { useToast } from "../hooks/use-toast";
import { api } from "../lib/api";
import { numberFormatter } from "../lib/format";

type SmtpFormState = {
  host: string;
  port: string;
  secure: boolean;
  user: string;
  password: string;
  clearPassword: boolean;
  editingPassword: boolean;
  from: string;
};
const toSmtpFormState = (smtp: SettingsPayload["smtp"]): SmtpFormState => ({
  host: smtp.host,
  port: String(smtp.port),
  secure: smtp.secure,
  user: smtp.user,
  password: "",
  clearPassword: false,
  editingPassword: !smtp.hasPassword,
  from: smtp.from,
});
export const SettingsPage = () => {
  useDocumentTitle("Settings \u2014 Irulan");
  const toast = useToast();
  const { hash } = useLocation();
  const [editing, setEditing] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const passwordInputRef = useRef<HTMLInputElement | null>(null);


  const [settings, setSettings] = useState<SettingsPayload | null>(null);
  const [bookshelves, setBookshelves] = useState<BookshelfSummary[]>([]);
  const [smtpForm, setSmtpForm] = useState<SmtpFormState>({
    host: "",
    port: "587",
    secure: false,
    user: "",
    password: "",
    clearPassword: false,
    editingPassword: true,
    from: "",
  });
  const [loading, setLoading] = useState(true);
  const [savingSmtp, setSavingSmtp] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [backingUp, setBackingUp] = useState(false);
  const { restoring, chooseBackup, restoreDialog } = useLibraryRestore(backingUp || savingSmtp);

  useEffect(() => {
    if (loading) return;
    if (editing) {
      scrollContentToTop();
      document.getElementById("smtp-host")?.focus();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      editButton.current?.focus();
    } else if (hash === "#library-backup") {
      document.getElementById("library-backup")?.focus();
    }
  }, [editing, loading, hash]);

  const closeEditor = () => {
    returnFocus.current = true;
    setEditing(false);
  };

  const loadSettings = useEffectEvent(async () => {
    setLoading(true);
    setLoadError(null);

    try {
      const [payload, shelfList] = await Promise.all([
        api.getSettings(),
        api.listBookshelves(),
      ]);
      setSettings(payload);
      setBookshelves(shelfList.bookshelves);
      setSmtpForm(toSmtpFormState(payload.smtp));
    } catch (requestError) {
      setLoadError(
        requestError instanceof Error ? requestError.message : "Could not load settings.",
      );
    } finally {
      setLoading(false);
    }
  });

  useEffect(() => {
    void loadSettings();
  }, []);

  useEffect(() => {
    if (smtpForm.editingPassword && settings?.smtp.hasPassword && !smtpForm.clearPassword) {
      passwordInputRef.current?.focus();
    }
  }, [settings?.smtp.hasPassword, smtpForm.clearPassword, smtpForm.editingPassword]);

  const onSaveSmtp = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingSmtp || restoring || backingUp) return;
    setSavingSmtp(true);

    const nextPort = Number(smtpForm.port);
    if (!Number.isInteger(nextPort) || nextPort < 1 || nextPort > 65535) {
      setSavingSmtp(false);
      toast({
        title: "Invalid SMTP port",
        description: "SMTP port must be a whole number between 1 and 65535.",
        variant: "error",
      });
      return;
    }

    try {
      const payload = await api.saveSmtpSettings({
        host: smtpForm.host.trim(),
        port: nextPort,
        secure: smtpForm.secure,
        user: smtpForm.user.trim(),
        password: smtpForm.password || undefined,
        clearPassword: smtpForm.clearPassword,
        from: smtpForm.from.trim(),
      });
      setSettings(payload);
      setSmtpForm(toSmtpFormState(payload.smtp));
      closeEditor();
      toast({
        title: "SMTP settings saved",
        description: payload.smtp.configured
          ? "SMTP settings saved."
          : "Add at least a host and sender address to finish setup.",
        variant: payload.smtp.configured ? "success" : "warning",
      });
    } catch (requestError) {
      toast({
        title: "Could not save SMTP",
        description:
          requestError instanceof Error
            ? requestError.message
            : "Could not save SMTP settings.",
        variant: "error",
      });
    } finally {
      setSavingSmtp(false);
    }
  };

  const onDownloadBackup = async () => {
    setBackingUp(true);
    try {
      const backup = await api.downloadLibraryBackup();
      const href = URL.createObjectURL(backup.blob);
      const link = document.createElement("a");
      link.href = href;
      link.download = backup.fileName;
      link.click();
      URL.revokeObjectURL(href);
      toast({
        title: "Library backup created",
        description: "The complete library backup was downloaded.",
        variant: "success",
      });
    } catch (requestError) {
      toast({
        title: "Could not create backup",
        description:
          requestError instanceof Error ? requestError.message : "The library backup failed.",
        variant: "error",
      });
    } finally {
      setBackingUp(false);
    }
  };

  if (loading && !settings) {
    return <SettingsSkeleton />;
  }

  const smtpConfigured = Boolean(settings?.smtp.configured);
  const smtpSender = settings?.smtp.from.trim() || null;
  const kindleDestinationCount = bookshelves.filter((bookshelf) => bookshelf.kindleEmail?.trim()).length;
  const normalizedSmtpPort = Number(smtpForm.port);
  const smtpDirty = Boolean(
    settings &&
      (smtpForm.host.trim() !== settings.smtp.host ||
        (!Number.isInteger(normalizedSmtpPort) || normalizedSmtpPort !== settings.smtp.port) ||
        smtpForm.secure !== settings.smtp.secure ||
        smtpForm.user.trim() !== settings.smtp.user ||
        smtpForm.password.length > 0 ||
        smtpForm.clearPassword ||
        smtpForm.from.trim() !== settings.smtp.from),
  );

  const busy = backingUp || restoring || savingSmtp;
  const cancelEdit = () => {
    if (settings) setSmtpForm(toSmtpFormState(settings.smtp));
    closeEditor();
  };

  if (editing) {
    return (
      <div className="page page-narrow settings-page">
        <Button className="backlink" disabled={savingSmtp} onClick={cancelEdit} size="sm" variant="ghost">
          <ArrowLeftIcon /> Settings
        </Button>
        <h1 className="page-title">Mail connection</h1>
        <p className="settings-help">Use your email provider’s SMTP settings to send books to Kindle.</p>
        <form className="settings-mail-form" onSubmit={onSaveSmtp}>
          <fieldset className="settings-form-grid" disabled={savingSmtp}>
            <div className="stack-xs">
              <Label className="field-label" htmlFor="smtp-host">
                SMTP host
              </Label>
              <Input
                autoComplete="url"
                id="smtp-host"
                name="smtp_host"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setSmtpForm((current) => ({ ...current, host: value }));
                }}
                placeholder="smtp.example.com"
                spellCheck={false}
                type="text"
                value={smtpForm.host}
              />
            </div>
            <div className="stack-xs">
              <Label className="field-label" htmlFor="smtp-port">
                SMTP port
              </Label>
              <Input
                id="smtp-port"
                inputMode="numeric"
                name="smtp_port"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setSmtpForm((current) => ({ ...current, port: value }));
                }}
                placeholder="587"
                type="number"
                required
                min={1}
                max={65535}
                spellCheck={false}
                value={smtpForm.port}
              />
            </div>
            <div className="stack-xs">
              <Label className="field-label" htmlFor="smtp-security">
                Security mode
              </Label>
              <Select
                onValueChange={(value) =>
                  setSmtpForm((current) => ({ ...current, secure: value === "true" }))
                }
                value={smtpForm.secure ? "true" : "false"}
              >
                <SelectTrigger className="w-full" id="smtp-security">
                  <SelectValue placeholder="Choose a security mode" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="false">STARTTLS if available</SelectItem>
                  <SelectItem value="true">Direct TLS / SSL</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="stack-xs">
              <Label className="field-label" htmlFor="smtp-user">
                Username
              </Label>
              <Input
                autoComplete="username"
                id="smtp-user"
                name="smtp_user"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setSmtpForm((current) => ({ ...current, user: value }));
                }}
                placeholder="sender@example.com"
                spellCheck={false}
                type="text"
                value={smtpForm.user}
              />
            </div>
            <div className="stack-xs">
              <Label className="field-label" htmlFor="smtp-from">
                Sender address
              </Label>
              <Input
                autoComplete="email"
                aria-describedby="smtp-from-help"
                id="smtp-from"
                name="smtp_from"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setSmtpForm((current) => ({ ...current, from: value }));
                }}
                placeholder="sender@example.com"
                spellCheck={false}
                type="email"
                value={smtpForm.from}
              />
              <p className="settings-help" id="smtp-from-help">Approve this address in your Amazon account.</p>
            </div>
            <div className="stack-xs">
              <Label className="field-label" htmlFor="smtp-password">
                Password or app password
              </Label>
              <Input
                autoComplete="new-password"
                disabled={smtpForm.clearPassword || !smtpForm.editingPassword}
                id="smtp-password"
                name="smtp_password"
                onChange={(event) => {
                  const value = event.currentTarget.value;
                  setSmtpForm((current) => ({
                    ...current,
                    password: value,
                    clearPassword: false,
                  }));
                }}
                placeholder={
                  smtpForm.clearPassword
                    ? "Password will be removed"
                    : smtpForm.editingPassword
                      ? settings?.smtp.hasPassword
                        ? "Enter a new password"
                        : "Required by many providers"
                      : settings?.smtp.passwordSource === "environment"
                        ? "Managed by environment"
                        : "Password saved"
                }
                ref={passwordInputRef}
                spellCheck={false}
                type="password"
                value={smtpForm.password}
              />
              {settings?.smtp.hasPassword ? (
                <div
                  aria-live="polite"
                  className={cn(
                    "smtp-password-state",
                    smtpForm.clearPassword && "smtp-password-state-pending",
                  )}
                >
                  {smtpForm.clearPassword ? (
                    <>
                      <span>Will be removed on save.</span>
                      <Button
                        onClick={() =>
                          setSmtpForm((current) => ({
                            ...current,
                            clearPassword: false,
                            editingPassword: false,
                          }))
                        }
                        size="xs"
                        type="button"
                        variant="outline"
                      >
                        Undo
                      </Button>
                    </>
                  ) : smtpForm.editingPassword ? (
                    <>
                      <span>Enter a replacement password.</span>
                      <Button
                        onClick={() =>
                          setSmtpForm((current) => ({
                            ...current,
                            password: "",
                            editingPassword: false,
                          }))
                        }
                        size="xs"
                        type="button"
                        variant="outline"
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      <Button
                        onClick={() =>
                          setSmtpForm((current) => ({
                            ...current,
                            editingPassword: true,
                          }))
                        }
                        size="xs"
                        type="button"
                        variant="outline"
                      >
                        Change password
                      </Button>
                      {settings.smtp.passwordSource === "app" ? (
                        <Button
                          onClick={() =>
                            setSmtpForm((current) => ({
                              ...current,
                              clearPassword: true,
                              editingPassword: false,
                              password: "",
                            }))
                          }
                          size="xs"
                          type="button"
                          variant="destructive"
                        >
                          Remove
                        </Button>
                      ) : null}
                    </>
                  )}
                </div>
              ) : null}
            </div>
          </fieldset>
          <div className="settings-form-footer">
            <Button disabled={busy || !settings || !smtpDirty} type="submit">
              {savingSmtp ? "Saving…" : "Save changes"}
            </Button>
            <Button disabled={savingSmtp} onClick={cancelEdit} type="button" variant="outline">Cancel</Button>
            <p className="settings-help">Saving overrides environment settings for this library.</p>
          </div>
        </form>

        <details className="settings-disclosure">
          <summary>How to approve a sender in Amazon</summary>
          {smtpSender && <p>Approve <strong>{smtpSender}</strong> in Amazon.</p>}
            <ol className="smtp-amazon-guide-list">
              <li>In Amazon, open <strong>Manage Your Content and Devices &gt; Preferences &gt; Personal Document Settings</strong>.</li>
              <li>Add your saved sender address to the <strong>Approved Personal Document E-mail List</strong>.</li>
              <li>Find your Kindle email address and save it on a bookshelf, then send a test from that bookshelf.</li>
            </ol>
            <p className="settings-help">Approval happens in Amazon. A saved mail connection does not verify approval or guarantee delivery.</p>
          <a href="https://www.amazon.com/sendtokindle/email" rel="noreferrer" target="_blank">
            Open Amazon’s guide <ExternalLink aria-hidden="true" size={14} />
          </a>
        </details>
        <details className="settings-disclosure">
          <summary>Troubleshoot delivery</summary>
          <p>Check the port, security mode and any app password your provider requires.
            Confirm Amazon has approved the sender and the shelf has the right Kindle address.
            Mail server acceptance does not guarantee Amazon delivery.</p>
        </details>
        <Link className="destinations-link" to="/bookshelves">Manage shelf addresses <ChevronRight size={14} /></Link>
      </div>
    );
  }

  return (
    <div className="page page-narrow settings-page">
      <Button asChild className="backlink" size="sm" variant="ghost">
        <Link to="/"><ArrowLeftIcon /> Back to bookshelf</Link>
      </Button>
      <h1 className="page-title">Settings</h1>
      {loadError && <p className="inline-error">{loadError}</p>}
      <section aria-labelledby="appearance-title">
        <h2 id="appearance-title">Appearance</h2>
        <div className="preference-row">
          <span>Theme</span>
          <ThemeButtons showLabels />
        </div>
      </section>

      <section aria-labelledby="library-backup">
        <h2 id="library-backup" tabIndex={-1}>Library backup</h2>
        <div className="preference-row">
          <div>Download a backup<p>Save books, notes, settings and reading positions in a ZIP file.</p></div>
          <Button disabled={busy} onClick={onDownloadBackup} variant="outline">
            <Download aria-hidden="true" />{backingUp ? "Creating backup…" : "Download backup"}
          </Button>
        </div>
        <div className="preference-row">
          <div>Restore from a backup<p>Replace this library after Irulan validates the backup.</p></div>
          <Button disabled={busy} onClick={chooseBackup} variant="outline">
            <RotateCcw aria-hidden="true" />{restoring ? "Restoring…" : "Restore from backup"}
          </Button>
        </div>
      </section>

      <section aria-labelledby="kindle-settings-title">
        <h2 id="kindle-settings-title">Send to Kindle</h2>
        <div className="preference-row">
          <div>Mail connection
            <p>{smtpConfigured ? "Configured" : "Not configured"}{smtpSender && ` · ${smtpSender}`}</p>
          </div>
          <Button disabled={busy || !settings} ref={editButton} onClick={() => setEditing(true)} variant="outline">
            {smtpConfigured ? "Edit" : "Set up email"} <ChevronRight aria-hidden="true" />
          </Button>
        </div>
        <div className="preference-row">
          <div>Kindle addresses<p>{kindleDestinationCount > 0
            ? `${numberFormatter.format(kindleDestinationCount)} ${kindleDestinationCount === 1 ? "shelf has" : "shelves have"} a Kindle address.`
            : "Each shelf can have its own Kindle address."}</p></div>
          <Button asChild variant="ghost"><Link to="/bookshelves">Manage shelves <ChevronRight aria-hidden="true" /></Link></Button>
        </div>
      </section>
      {restoreDialog}
    </div>
  );
};
