// PalmDOC and MOBI record handling adapted from BookBridge 7.17.0
// src/utils/mobi_text.py (see BookBridge.LICENSE).
import { decodeHTML } from "entities";
import type { EpubReaderTextSection } from "../server/services/epub";
import { createReaderTextLocation } from "../shared/reader-text";
import { ProbeError } from "./kindle";

function check(ok: boolean): asserts ok {
  if (!ok) throw new ProbeError("Unsupported, encrypted or incomplete Kindle document.");
}

function stripTrailer(record: Buffer, flags: number) {
  let end = record.length;
  for (let bits = flags >> 1; bits; bits >>= 1) {
    if (!(bits & 1)) continue;
    let size = 0;
    for (let i = 1; i <= 4; i++) {
      check(end >= i);
      const byte = record[end - i];
      size |= (byte & 127) << (7 * (i - 1));
      if (byte & 128) break;
    }
    check(size > 0 && size <= end);
    end -= size;
  }
  if (flags & 1) end -= (record[end - 1] & 3) + 1;
  check(end >= 0);
  return record.subarray(0, end);
}

function unpack(record: Buffer, output: Buffer) {
  let written = 0;
  for (let i = 0; i < record.length && written < output.length;) {
    const code = record[i++];
    if (code > 0 && code <= 8) {
      check(i + code <= record.length);
      written += record.copy(output, written, i, i + code);
      i += code;
    } else if (code < 128) {
      output[written++] = code;
    } else if (code >= 192) {
      output[written++] = 32;
      if (written < output.length) output[written++] = code ^ 128;
    } else {
      check(i < record.length);
      const pair = (code << 8) | record[i++];
      const distance = (pair >> 3) & 2047;
      check(distance > 0 && distance <= written);
      for (let n = (pair & 7) + 3; n && written < output.length; n--) {
        output[written] = output[written - distance];
        written++;
      }
    }
  }
  return written;
}

export function mobiHtml(download: Buffer) {
  const pdb = download.toString("latin1", 60, 68) === "BOOKMOBI" ? download : download.subarray(60);
  check(pdb.length >= 78 && pdb.toString("latin1", 60, 68) === "BOOKMOBI");
  const count = pdb.readUInt16BE(76);
  check(count >= 2 && 78 + count * 8 <= pdb.length);
  const offsets = Array.from({ length: count }, (_, i) => pdb.readUInt32BE(78 + 8 * i));
  offsets.push(pdb.length);
  check(offsets[0] >= 78 + count * 8 && offsets.every((v, i) => !i || v >= offsets[i - 1]));
  const header = pdb.subarray(offsets[0], offsets[1]);
  check(header.length >= 32 && header.toString("latin1", 16, 20) === "MOBI");
  const compression = header.readUInt16BE(0);
  const length = header.readUInt32BE(4);
  const records = header.readUInt16BE(8);
  check((compression === 1 || compression === 2) && header.readUInt16BE(12) === 0);
  check(length > 0 && length <= 32 * 1024 * 1024 && records < count && header.readUInt32BE(28) === 65001);
  const extended = header.readUInt32BE(20) >= 0xe4;
  check(!extended || header.length >= 0xf4);
  const flags = extended ? header.readUInt16BE(0xf2) : 0;
  const html = Buffer.alloc(length);
  let written = 0;
  for (let i = 1; i <= records; i++) {
    const record = stripTrailer(pdb.subarray(offsets[i], offsets[i + 1]), flags);
    written += compression === 1 ? record.copy(html, written) : unpack(record, html.subarray(written));
  }
  check(written === length);
  return html;
}

type Section = Pick<EpubReaderTextSection, "href" | "text" | "label">;

// Ignore formatting, spacing and punctuation differences. Retain source UTF-16 offsets
// so a match refers to the original EPUB, including around surrogate pairs.
function letters(text: string) {
  return text.replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
}

export function locatePassage(html: Buffer, offset: number, sections: Section[]) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset >= html.length) return null;
  // An offset can point into a tag, entity or UTF-8 sequence. Start at the next
  // visible character, keeping context on both sides, even at the end of a chapter.
  const markup = html.toString("utf8");
  let before = "";
  let after = "";
  let bytes = 0;
  let hidden = false;
  for (const [token] of markup.matchAll(/<(?:[^>"']|"[^"]*"|'[^']*')*>|&#?[\da-z]+;|[^<&]+|[<&]/gi)) {
    const start = bytes;
    bytes += Buffer.byteLength(token);
    if (token.startsWith("<")) {
      if (/^<head\b/i.test(token)) hidden = true;
      if (/^<\/head\b|^<body\b/i.test(token)) hidden = false;
      continue;
    }
    if (hidden) continue;
    const value = token.startsWith("&") ? decodeHTML(token) : token;
    if (bytes <= offset) before = (before + value).slice(-512);
    else if (start >= offset || value !== token) after += value;
    else {
      const left = html.toString("utf8", start, offset).replace(/�$/, "");
      before = (before + left).slice(-512);
      after += value.slice(left.length);
    }
    if (after.length >= 512) break;
  }
  const left = letters(before);
  const right = letters(after);
  const indexed = sections.map(section => ({ section, key: letters(section.text) }));
  for (const [back, ahead] of [[48, 64], [0, 80], [80, 0]]) {
    const prefix = back ? left.slice(-back) : "";
    const needle = prefix + right.slice(0, ahead);
    if (needle.length < 40) continue;
    const hits = indexed.filter(row => row.key.includes(needle));
    if (hits.length !== 1) continue;
    const { key, section } = hits[0];
    const at = key.indexOf(needle);
    if (key.lastIndexOf(needle) !== at) continue;
    const target = at + prefix.length;
    let n = 0;
    for (const match of section.text.matchAll(/[\p{L}\p{N}]/gu)) {
      if (n >= target) {
        const location = createReaderTextLocation(section.href, section.text, match.index);
        if (!location) return null;
        return { label: section.label, location, preview: section.text.slice(match.index, match.index + 160) };
      }
      n += match[0].toLowerCase().length;
    }
  }
  return null;
}
