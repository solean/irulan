import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { ProbeError } from "./kindle";

export function sentBooks() {
  const db = path.join(homedir(), "Library/Application Support/irulan/data/app.db");
  // Do not start the server, migrate the database, or create SQLite sidecar files.
  if (!existsSync(db)) throw new ProbeError("No Irulan desktop library found.");
  const live = existsSync(`${db}-wal`);
  if ((live && !existsSync(`${db}-shm`)) || existsSync(`${db}-journal`)) {
    throw new ProbeError("Quit Irulan before reading the desktop catalog.");
  }
  const output = execFileSync("/usr/bin/sqlite3", [
    "-readonly", "-json", live ? db : `${pathToFileURL(db).href}?immutable=1`,
    `SELECT b.title, b.author, b.file_path, date(max(d.sent_at)/1000, 'unixepoch') AS sent
     FROM books b JOIN deliveries d ON d.book_id=b.id
     WHERE d.status='sent' GROUP BY b.id ORDER BY max(d.sent_at) DESC`,
  ], { encoding: "utf8" });
  return z.array(z.object({
    title: z.string(), author: z.string(), file_path: z.string(), sent: z.string().nullable(),
  })).parse(JSON.parse(output.trim() || "[]"));
}

export function titleMatches(title: string, candidate: string) {
  const clean = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\.epub$/i, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const key = clean(title);
  const other = clean(candidate);
  return !!key && (key === other || other.replace(/ (?:19|20)\d\d$/, "") === key);
}
