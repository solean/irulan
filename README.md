# Irulan

A local-first, single-user EPUB manager focused on:

- importing EPUB files
- browsing a clean bookshelf
- reading EPUBs in the browser (press `?` in the reader for keyboard shortcuts)
- sending a selected EPUB to a Kindle email address

This project intentionally does not do format conversion.

## Stack

- Node.js 24+ (Bun is the package manager; the server and tests run on Node)
- Hono
- React + Vite
- SQLite via better-sqlite3 + Drizzle
- Electron for macOS desktop packaging

## Run It

1. Copy `.env.example` to `.env`.
2. If `5173` is busy, set `WEB_PORT` to another port in `.env`.
3. If you expect large uploads or slower disks, raise `SERVER_IDLE_TIMEOUT_SECONDS`.
4. Fill in your SMTP values.
5. Run:

```bash
bun install
bun run dev
```

The app runs at:

- web UI: `http://localhost:<WEB_PORT>`
- API: `http://localhost:8787`

Example:

```bash
WEB_PORT=4173 bun run dev
```

The API server defaults `SERVER_IDLE_TIMEOUT_SECONDS` to `120` so EPUB uploads and import processing are not cut off by the runtime's default 10 second socket timeout.

## Build

```bash
bun run build
bun run start
```

## Test

```bash
bun run test
bun run check
```

`bun run test` runs the Vitest suite. `bun run check` type-checks with `tsc` and then lints
with Biome; `bun run lint` runs the linter on its own. Formatting is deliberately not
enforced.

## macOS Desktop

Run the Electron app locally:

```bash
bun run electron
```

Build a packaged macOS app:

```bash
bun run electron:pack
```

Create distributable macOS artifacts:

```bash
bun run electron:dist
```

The desktop app stores its library data under `~/Library/Application Support/irulan/` instead of the repo-local `data/` and `storage/` folders, using the same `data/` and `storage/` layout described in [Data Layout](#data-layout). Use **Settings → Library backup** to move or copy a library; editing these files directly while the app is running can break it.

## Kindle Delivery

To send books to Kindle:

1. Find your Kindle email address in Amazon's Kindle settings.
2. Add your sender email to Amazon's approved personal document sender list.
3. Save the Kindle address in the app settings.
4. Send an imported EPUB from the detail page.

SMTP success only confirms the email was accepted by your SMTP server. Amazon may still reject it afterward if the sender is not approved.

### Read-only Kindle position probe (macOS)

This standalone experiment uses the desktop library and an unofficial Amazon.com
interface. It supports personal documents archived through Send to Kindle.
Sync the Kindle over Wi-Fi first. List previous deliveries, then run the probe
with the number of the book you want to check.

```sh
bun run kindle:probe --list
bun run kindle:probe 1
```

Confirm the title and sign in directly in the Amazon window. This registers
**Irulan Probe** as a Kindle for iOS device. Each run that completes registration
adds a device. Remove it afterward in Amazon’s Manage Your Content and Devices.
The registration grants access to personal documents. The probe keeps device
keys in memory and uses only GET requests after registration. It never updates
reading progress, sends books, or starts the Irulan server.

**Registration risk.** [BookBridge disabled this integration](https://github.com/cporcellijr/bookbridge/releases/tag/v7.17.1)
after Amazon removed devices it had registered. To test error handling offline,
run `bun run test src/kindle-probe`. This uses simulated Amazon responses.

If registration fails, the dialog and terminal show the HTTP status and any
recognized Amazon error code and message. The probe reads up to 16 KiB of the
error response in memory. It only displays approved diagnostic words from
specific JSON fields. Unknown or sensitive details are withheld. No raw
response is logged or saved, and registration is never retried automatically.

The probe looks for a matching title and asks you to choose between duplicates.
A new device can see an incomplete list. If the title is missing, the probe
waits for Amazon's refresh interval (normally five minutes, up to ten) and tries
once more. The result shows Amazon's most recent and furthest byte offsets
separately. For a recent position it downloads that personal document to memory
and tries to find a unique passage in the original EPUB. Byte offsets are
internal to the converted book and differ from the Kindle's displayed location.
The last uploaded position may lag behind an open or offline reader.

The Amazon client and MOBI decoder adapt parts of
[BookBridge 7.17.0](https://github.com/cporcellijr/bookbridge/tree/v7.17.0)
under its [MIT license](src/kindle-probe/BookBridge.LICENSE).

## Data Layout

Local app data is stored under:

- `data/app.db`
- `data/app.db.bak`
- `storage/books/<book-id>/original.epub`
- `storage/books/<book-id>/cover.*`
- `storage/books/<book-id>/reader/manifest.json` — the reader's section list. Section and
  asset bytes are read out of `original.epub` on request, so nothing is unpacked to disk.
  Content extracted by older builds is removed on the next start.
- `storage/.trash/` — where a deleted book's files wait until its rows are gone, so a
  failed delete can put them back. On startup, files belonging to books still in the
  catalog are restored; files from committed deletions are removed.
- `data/.library-restore.json` — a temporary restore journal. Startup uses it to
  recover an interrupted restore before opening the catalog.

You can override the storage locations with:

- `EBOOK_DATA_DIR`
- `EBOOK_STORAGE_DIR`

## Database Durability

SQLite writes use WAL mode with `synchronous = FULL`. Commits flush the WAL to disk;
a clean shutdown checkpoints it into `data/app.db`. After an interrupted process,
SQLite replays the WAL on the next open. Do not copy only `app.db` while the app is
running: committed changes may still be in its `-wal` sidecar.

On startup Irulan runs SQLite's `quick_check`. If the primary database is missing
or corrupt, Irulan restores the last usable `data/app.db.bak`. Corruption recovery
displays a notice. Lock and I/O errors stop startup and leave the catalog in place.
The recovery copy is refreshed with SQLite's online backup once
per startup and after a library restore, not after every save. Recovery can
therefore lose changes made since that snapshot. An unusable existing database
without a valid backup stops startup; a fresh installation creates an empty database.

## Library Backup and Restore

Settings provides a complete-library ZIP backup containing the database, original
EPUBs, covers, shelves, settings, delivery history, bookmarks, annotations, and
reading positions. Reading positions live in SQLite and survive desktop restarts;
older browser-local positions migrate when no library position is saved.

Restore validates archive paths, file sizes and hashes, and the database before
replacing the library. A restore journal retains the previous catalog and book
files until the replacement is committed. If interrupted, startup rolls back an
uncommitted restore or finishes cleanup for a committed one. Recovery failures
stop startup and preserve recovery files for inspection.

The automatic `app.db.bak` covers only the catalog. Use the complete-library ZIP
backup to protect EPUBs and covers too. SMTP passwords encrypted by the operating
system may need to be entered again when restoring on another machine.
