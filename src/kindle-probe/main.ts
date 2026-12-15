import { app, BrowserWindow, dialog, session } from "electron";
import { extractEpubReaderTextSections } from "../server/services/epub";
import { sentBooks, titleMatches } from "./catalog";
import { loginCode, loginRequest, ProbeError, register } from "./kindle";
import { locatePassage, mobiHtml } from "./passage";

async function signIn() {
  const login = loginRequest();
  const isolated = session.fromPartition("kindle-probe", { cache: false });
  isolated.setPermissionRequestHandler((_contents, _permission, reply) => reply(false));
  isolated.on("will-download", event => event.preventDefault());
  const win = new BrowserWindow({
    width: 620, height: 800, title: "Irulan Probe — Amazon.com sign-in",
    webPreferences: {
      session: isolated, sandbox: true, contextIsolation: true, nodeIntegration: false, devTools: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("page-title-updated", event => event.preventDefault());
  console.log("Waiting for sign-in in the Amazon.com window.");
  try {
    const code = await new Promise<string | null>((resolve, reject) => {
      win.once("closed", () => resolve(null));
      const fail = () => reject(new ProbeError("Amazon sign-in could not be completed."));
      isolated.webRequest.onBeforeRequest((details, callback) => {
        if (details.resourceType !== "mainFrame") return callback({});
        const url = new URL(details.url);
        if (url.protocol !== "https:" || !url.hostname.endsWith(".amazon.com")) {
          callback({ cancel: true });
          return fail();
        }
        if (url.pathname !== "/ap/maplanding") return callback({});
        const result = loginCode(details.url);
        if (result) resolve(result);
        else fail();
        callback({ cancel: true });
      });
      void win.loadURL(login.url).catch(fail);
    });
    if (!code) return null;
    win.hide();
    console.log("Sign-in complete. Registering Irulan Probe.");
    return await register(login, code);
  } finally {
    if (!win.isDestroyed()) win.destroy();
    await isolated.clearStorageData();
  }
}

async function run() {
  const index = Number(process.argv[2] ?? "1") - 1;
  const books = sentBooks();
  if (process.argv[2] === "--list") {
    for (const [i, book] of books.entries()) console.log(i + 1, book.title, book.author, book.sent);
    return;
  }
  const book = books[index];
  if (!book) throw new ProbeError("Choose a sent book by number. Run with --list to see the options.");
  const sections = await extractEpubReaderTextSections(book.file_path);
  console.log("Read", sections.length, "EPUB sections for", book.title);
  const { response } = await dialog.showMessageBox({
    message: `Check Kindle progress for “${book.title}”?`,
    detail: "Sign in directly with Amazon.com. This unofficial connection adds a Kindle for iOS device named Irulan Probe. It reads your library and this personal document without changing progress. Keys stay in memory. Remove the device in Amazon’s Manage Your Content and Devices afterward.",
    buttons: ["Sign in to Amazon", "Cancel"], cancelId: 1,
  });
  if (response !== 0) return;
  const reader = await signIn();
  if (!reader) return;
  console.log("Registered. Looking for the selected book.");
  let { documents, retryAfter } = await reader.library();
  let matches = documents.filter(doc => titleMatches(book.title, doc.title));
  if (!matches.length && retryAfter <= 600) {
    console.log("No matching title on first listing. Retrying once in", retryAfter, "seconds.");
    await new Promise(resolve => setTimeout(resolve, retryAfter * 1000));
    ({ documents } = await reader.library());
    matches = documents.filter(doc => titleMatches(book.title, doc.title));
  }
  if (!matches.length) throw new ProbeError("No matching title in the available library listing. Check document archiving and the Amazon account.");
  let doc = matches[0];
  if (matches.length > 1) {
    const { response } = await dialog.showMessageBox({
      message: "Which Kindle copy should be checked?",
      buttons: [...matches.map(item => `${item.title} · …${item.id.slice(-6)}`), "Cancel"],
      cancelId: matches.length,
    });
    doc = matches[response];
    if (!doc) return;
  }
  const { recent, furthest } = await reader.position(doc.id);
  const summary = "Most recent byte offset: " + (recent ?? "unavailable") +
    "\nFurthest byte offset: " + (furthest ?? "unavailable");
  console.log(summary);
  let detail = "No most recent position. Open the book on Kindle and sync while online.";
  if (recent !== null) {
    detail = "No unique EPUB passage matched the reported position.";
    try {
      const html = mobiHtml(await reader.download(doc.id));
      const hit = locatePassage(html, recent, sections);
      if (hit) {
        const location = `${hit.label} · ${hit.location.sectionHref} · text offset ${hit.location.offset}`;
        console.log("Matched:", location);
        detail = `${location}\n\n“${hit.preview.trim()}…”`;
      }
    } catch (error) {
      detail = error instanceof ProbeError ? error.message : "Could not decode the Kindle copy.";
    }
  }
  await dialog.showMessageBox({
    message: book.title, detail: `${summary}\n\n${detail}\n\nNo reading positions were changed.`,
  });
}

app.setName("Irulan Probe");
app.on("window-all-closed", () => { /* Finish the lookup after closing the login window. */ });
void app.whenReady().then(run).catch(error => {
  const message = error instanceof ProbeError ? error.message : "Could not read the catalog, EPUB or Amazon response.";
  console.error(message);
  dialog.showErrorBox("Irulan Probe", message);
  process.exitCode = 1;
}).finally(() => app.quit());
