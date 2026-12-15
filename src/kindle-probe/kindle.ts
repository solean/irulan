// Amazon.com personal documents only. Adapted from BookBridge 7.17.0
// src/api/kindle_client.py (see BookBridge.LICENSE).
import { createHash, createPrivateKey, randomBytes, sign } from "node:crypto";
import { XMLParser } from "fast-xml-parser";
import { z } from "zod";

const deviceType = "AGZZ1ST63LKBW";
const landing = "https://www.amazon.com/ap/maplanding";
const content = "https://cde-ta-g7g.amazon.com/FionaCDEServiceEngine/";

export class ProbeError extends Error {}

export function loginRequest() {
  const serial = randomBytes(16).toString("hex");
  const clientId = Buffer.from(`${serial}#${deviceType}`).toString("hex");
  const verifier = randomBytes(32).toString("base64url");
  const identifier = "http://specs.openid.net/auth/2.0/identifier_select";
  const params = new URLSearchParams({
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "checkid_setup",
    "openid.claimed_id": identifier,
    "openid.identity": identifier,
    "openid.assoc_handle": "amzn_device_us",
    "openid.return_to": landing,
    "openid.pape.max_auth_age": "0",
    "openid.ns.oa2": "http://www.amazon.com/ap/ext/oauth/2",
    "openid.oa2.response_type": "code",
    "openid.oa2.code_challenge_method": "S256",
    "openid.oa2.code_challenge": createHash("sha256").update(verifier).digest("base64url"),
    "openid.oa2.client_id": `device:${clientId}`,
    "openid.oa2.scope": "device_auth_access",
    "openid.ns.pape": "http://specs.openid.net/extensions/pape/1.0",
    accountStatusPolicy: "P1", pageId: "amzn_device_common_dark", language: "en_US",
  });
  return { url: `https://www.amazon.com/ap/signin?${params}`, verifier, serial, clientId };
}

export function loginCode(address: string) {
  const url = URL.parse(address);
  if (!url || url.username || url.password || url.origin + url.pathname !== landing) return null;
  const codes = url.searchParams.getAll("openid.oa2.authorization_code");
  return codes.length === 1 && codes[0] ? codes[0] : null;
}

// Never propagate a fetch error, redirected URL or response body into diagnostics.
async function request(label: string, url: string, init: RequestInit, maxBytes = 8 * 1024 * 1024) {
  const controller = new AbortController();
  try {
    const response = await fetch(url, {
      ...init, redirect: "error", signal: AbortSignal.any([controller.signal, AbortSignal.timeout(60_000)]),
    });
    if (!response.ok) throw new ProbeError(`${label} failed (HTTP ${response.status}).`);
    const chunks: Buffer[] = [];
    let size = 0;
    if (response.body) {
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > maxBytes) throw new ProbeError(`${label} exceeded the probe size limit.`);
        chunks.push(Buffer.from(chunk));
      }
    }
    return Buffer.concat(chunks);
  } catch (error) {
    if (error instanceof ProbeError) throw error;
    throw new ProbeError(`${label} failed. Check your network and Amazon account region.`);
  } finally {
    controller.abort();
  }
}

function parseJson(data: Buffer) {
  try { return JSON.parse(data.toString("utf8")); }
  catch { throw new ProbeError("Amazon returned invalid JSON."); }
}

function readKey(raw: string) {
  if (raw.startsWith("-----BEGIN")) return createPrivateKey(raw);
  const key = Buffer.from(raw, "base64");
  try { return createPrivateKey({ key, format: "der", type: "pkcs8" }); }
  catch { return createPrivateKey({ key, format: "der", type: "pkcs1" }); }
}

// The sole POST is registration, after interactive consent. No cookies are retained.
export async function register(login: ReturnType<typeof loginRequest>, code: string) {
  const data = await request("Kindle registration", "https://api.amazon.com/auth/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Accept-Language": "en-US" },
    body: JSON.stringify({
      requested_token_type: ["mac_dms"],
      registration_data: {
        domain: "Device", app_version: "6.38.0.100", device_type: deviceType,
        device_name: "Irulan Probe", os_version: "17.0", device_serial: login.serial,
        device_model: "iPhone", app_name: "Kindle for iOS", software_version: "1184366692",
      },
      auth_data: {
        client_id: login.clientId, authorization_code: code, code_verifier: login.verifier,
        code_algorithm: "SHA-256", client_domain: "DeviceLegacy",
      },
      requested_extensions: ["device_info"],
    }),
  });
  const credentials = parseJson(data)?.response?.success?.tokens?.mac_dms;
  try {
    const key = readKey(credentials.device_private_key.trim());
    const token = credentials.adp_token;
    if (key.asymmetricKeyType === "rsa" && typeof token === "string" && /^[!-~]+$/.test(token)) {
      return kindleReader(token, key);
    }
  } catch { /* Credentials are deliberately never included in errors. */ }
  throw new ProbeError("Amazon did not return usable Kindle device credentials.");
}

const docId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
const listing = z.object({
  ASIN: docId, title: z.string().default(""), cde_contenttype: z.literal("PDOC"),
});

export function parseLibrary(xml: string) {
  const parser = new XMLParser({
    parseTagValue: false, removeNSPrefix: true, isArray: name => name === "meta_data",
  });
  const response = parser.parse(xml)?.response;
  if (!response) throw new ProbeError("Amazon returned an unreadable library listing.");
  const entries: unknown[] = response.add_update_list?.meta_data ?? [];
  const documents = entries.flatMap(entry => {
    const result = listing.safeParse(entry);
    return result.success ? [{ id: result.data.ASIN, title: result.data.title }] : [];
  });
  const seconds = Number(response.min_sync_metadata_request_interval);
  return { documents, retryAfter: Number.isSafeInteger(seconds) ? Math.max(300, seconds) : 300 };
}

export function parsePosition(data: Buffer) {
  const records = data.toString().trim() ? parseJson(data)?.payload?.records : [];
  if (!Array.isArray(records)) throw new ProbeError("Missing Kindle position records.");
  const at = (type: string) => {
    const record = records.find(item => item?.type === type);
    if (!record) return null;
    const value = record.location;
    if ((typeof value !== "string" && typeof value !== "number") ||
        !/^\d+$/.test(String(value)) || !Number.isSafeInteger(Number(value))) {
      throw new ProbeError("Amazon returned an invalid reading position.");
    }
    return Number(value);
  };
  return { recent: at("kindle.most_recent_read"), furthest: at("kindle.lpr") };
}

function kindleReader(token: string, key: ReturnType<typeof readKey>) {
  function get(label: string, url: URL, limit?: number) {
    const date = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
    const message = ["GET", url.pathname + url.search, date, "", token].join("\n");
    const signature = sign("sha256", Buffer.from(message), key).toString("base64");
    return request(label, url.href, {
      method: "GET",
      headers: {
        "x-adp-token": token,
        "x-adp-alg": "SHA256withRSA:1.0",
        "x-adp-signature": `${signature}:${date}`,
      },
    }, limit);
  }
  const documentUrl = (path: string, id: string) =>
    new URL(`${content + path}?type=PDOC&key=${docId.parse(id)}`);
  return {
    async library() {
      const url = new URL("https://todo-ta-g7g.amazon.com/FionaTodoListProxy/syncMetaData?type=EBOK");
      return parseLibrary((await get("Library lookup", url)).toString());
    },
    async position(id: string) {
      return parsePosition(await get("Position lookup", documentUrl("sidecar", id)));
    },
    download: (id: string) => get("Document download", documentUrl("FSDownloadContent", id), 64 * 1024 * 1024),
  };
}
