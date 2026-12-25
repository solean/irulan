import { generateKeyPairSync, verify } from "node:crypto";
import { afterEach, expect, it, vi } from "vitest";
import { titleMatches } from "./catalog";
import { loginCode, loginRequest, parseLibrary, parsePosition, register } from "./kindle";
import { locatePassage, mobiHtml } from "./passage";

afterEach(() => { vi.unstubAllGlobals(); });

const listing = `<response><add_update_list>
  <meta_data><ASIN>0012</ASIN><title>Test &amp; Book</title><cde_contenttype>PDOC</cde_contenttype></meta_data>
  <meta_data><ASIN>STORE</ASIN><title>Another</title><cde_contenttype>EBOK</cde_contenttype></meta_data>
</add_update_list></response>`;
const sidecar = (records: unknown[]) => Buffer.from(JSON.stringify({ payload: { records } }));

it("accepts exactly one code from the Amazon HTTPS callback", () => {
  const url = "https://www.amazon.com/ap/maplanding?openid.oa2.authorization_code=sample";
  expect(loginCode(url)).toBe("sample");
  expect(loginCode(url.replace("amazon.com", "amazon.com.example"))).toBeNull();
  expect(loginCode(url.replace("https:", "http:"))).toBeNull();
  expect(loginCode(`${url}&openid.oa2.authorization_code=second`)).toBeNull();
});

it("limits the listing to personal documents and tolerates a filename year", () => {
  expect(parseLibrary(listing)).toEqual({ documents: [{ id: "0012", title: "Test & Book" }], retryAfter: 300 });
  expect(titleMatches("Test & Book", "Test & Book 2011.epub")).toBe(true);
  expect(titleMatches("Test & Book", "Test & Book 2")).toBe(false);
});

it("distinguishes recent, furthest, zero, absent, and invalid offsets", () => {
  const furthest = { type: "kindle.lpr", location: "19800" };
  const recent = { type: "kindle.most_recent_read", location: 0 };
  expect(parsePosition(sidecar([furthest, recent]))).toEqual({ recent: 0, furthest: 19800 });
  expect(parsePosition(sidecar([furthest])).recent).toBeNull();
  expect(parsePosition(Buffer.alloc(0))).toEqual({ recent: null, furthest: null });
  expect(() => parsePosition(sidecar([{ ...recent, location: "-1" }]))).toThrow();
});

it("only registers once and signs the three read requests without following redirects", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const device = {
    device_private_key: privateKey.export({ type: "pkcs8", format: "der" }).toString("base64"),
    adp_token: "{enc:example}",
  };
  const mock = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ response: { success: { tokens: { mac_dms: device } } } }))
    .mockResolvedValueOnce(new Response(listing))
    .mockResolvedValueOnce(new Response(""))
    .mockResolvedValueOnce(new Response("content"));
  vi.stubGlobal("fetch", mock);
  const reader = await register(loginRequest(), "example");
  const { documents } = await reader.library();
  await reader.position(documents[0].id);
  await reader.download(documents[0].id);
  expect(mock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
    ["https://api.amazon.com/auth/register", "POST"],
    ["https://todo-ta-g7g.amazon.com/FionaTodoListProxy/syncMetaData?type=EBOK", "GET"],
    ["https://cde-ta-g7g.amazon.com/FionaCDEServiceEngine/sidecar?type=PDOC&key=0012", "GET"],
    ["https://cde-ta-g7g.amazon.com/FionaCDEServiceEngine/FSDownloadContent?type=PDOC&key=0012", "GET"],
  ]);
  for (const [input, init] of mock.mock.calls) {
    expect(init?.redirect).toBe("error");
    if (init?.method === "POST") continue;
    const url = new URL(String(input));
    const header = new Headers(init?.headers).get("x-adp-signature") ?? "";
    const [signature, ...rest] = header.split(":");
    const message = ["GET", url.pathname + url.search, rest.join(":"), "", device.adp_token].join("\n");
    expect(verify("sha256", Buffer.from(message), publicKey, Buffer.from(signature, "base64"))).toBe(true);
  }
  mock.mockResolvedValueOnce(Response.json({ error: "InvalidToken" }, { status: 403 }));
  await expect(reader.library()).rejects.toMatchObject({ message: "Library lookup failed (HTTP 403)." });
});

it("shows the registration status, Amazon code and reason without extra response fields or retries", async () => {
  const mock = vi.fn().mockResolvedValue(Response.json({
    response: { error: {
      code: "InvalidToken", message: "Auth time of the token is expired",
      detail: { authorization_code: "sensitive", device_private_key: "private key" },
    } },
    tokens: { adp_token: "sensitive" },
  }, { status: 400 }));
  vi.stubGlobal("fetch", mock);
  await expect(register(loginRequest(), "sensitive")).rejects.toMatchObject({
    message: "Kindle registration failed (HTTP 400).\nAmazon returned InvalidToken — Auth time of the token is expired",
  });
  expect(mock).toHaveBeenCalledTimes(1);
});

it("recognizes a top-level OAuth failure and a failure inside an HTTP success", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(Response.json({ error: "invalid_grant", error_description: "Invalid authorization code." }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ response: { failure: { errorCode: "InvalidDeviceType" } } })));
  await expect(register(loginRequest(), "sensitive")).rejects.toMatchObject({
    message: "Kindle registration failed (HTTP 400).\nAmazon returned invalid_grant — Invalid authorization code.",
  });
  await expect(register(loginRequest(), "sensitive")).rejects.toMatchObject({
    message: "Kindle registration failed.\nAmazon returned InvalidDeviceType",
  });
});

it.each([
  "Invalid token for person@example.org",
  "https://www.amazon.com/ap/maplanding?openid.oa2.authorization_code=danger",
  "Bad request\nAuthorization: Bearer secret",
  "Invalid authorization code Login",
  "Device registration failed for PrivateName",
  { message: "InvalidToken" },
])("withholds unsafe messages but preserves the error code (%#)", async message => {
  const response = Response.json({ response: { error: { code: "BadRequest", message } } }, { status: 400 });
  vi.stubGlobal("fetch", async () => response);
  await expect(register(loginRequest(), "Login")).rejects.toMatchObject({
    message: "Kindle registration failed (HTTP 400).\nAmazon returned BadRequest",
  });
});

it("does not echo login values even when they look like symbolic errors", async () => {
  const login = { ...loginRequest(), verifier: "InvalidToken" };
  vi.stubGlobal("fetch", async () => Response.json({
    error: { code: login.verifier, message: "Invalid code" },
  }, { status: 403 }));
  await expect(register(login, "Invalid")).rejects.toMatchObject({
    message: "Kindle registration failed (HTTP 403).\nAmazon error details withheld for privacy.",
  });
});

it.each(["", "private information", "{", "<html>private</html>", `${" ".repeat(16384)}{"error":"InvalidToken"}`])(
  "keeps just the HTTP status for an unreadable or oversized failure (%#)", async body => {
    vi.stubGlobal("fetch", async () => new Response(body, { status: 403 }));
    await expect(register(loginRequest(), "sensitive")).rejects.toMatchObject({
      message: "Kindle registration failed (HTTP 403).",
    });
  },
);

it("does not expose network exception text or credentials", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("https://example.org/?token=sensitive")));
  await expect(register(loginRequest(), "sensitive")).rejects.toMatchObject({
    message: "Kindle registration failed. Check your network and Amazon account region.",
  });
});

function documentFixture(record: Buffer, length: number, compression = 1) {
  const pdb = Buffer.alloc(96);
  pdb.write("BOOKMOBI", 60);
  pdb.writeUInt16BE(2, 76);
  pdb.writeUInt32BE(96, 78);
  pdb.writeUInt32BE(96 + 244, 86);
  const header = Buffer.alloc(244);
  header.writeUInt16BE(compression, 0);
  header.writeUInt32BE(length, 4);
  header.writeUInt16BE(1, 8);
  header.write("MOBI", 16);
  header.writeUInt32BE(228, 20);
  header.writeUInt32BE(65001, 28);
  header.writeUInt16BE(3, 242);
  return Buffer.concat([Buffer.alloc(60), pdb, header, record, Buffer.from([0, 0x81])]);
}

it("decodes PalmDOC, including literal, repeating and space runs, discarding record trailers", () => {
  const compressed = Buffer.from([3, 97, 98, 99, 0x80, 24, 0xe1]);
  expect(mobiHtml(documentFixture(compressed, 8, 2)).toString()).toBe("abcabc a");
  expect(() => mobiHtml(documentFixture(Buffer.from([0x80, 8]), 3, 2))).toThrow();
  const encrypted = documentFixture(compressed, 8, 2);
  encrypted.writeUInt16BE(1, 60 + 96 + 12);
  expect(() => mobiHtml(encrypted)).toThrow();
});

it("maps UTF-8 byte positions across entities and markup to a unique UTF-16 EPUB location", () => {
  const lead = "The café 🐈 & the oak. ";
  const passage = "Suddenly the sun came out and the birds began to sing again high in the branches.";
  const section = { text: lead + passage, label: "Two", href: "two.xhtml" };
  const prefix = "<head><title>Hidden</title></head><p>The café 🐈 &amp; the <em>oak</em>. ";
  const raw = Buffer.from(`${prefix}${passage}</p>`);
  const html = mobiHtml(documentFixture(raw, raw.length));
  const at = Buffer.byteLength(prefix);
  expect(locatePassage(html, at, [section])?.location.offset).toBe(lead.length);
  expect(locatePassage(html, at, [section, section])).toBeNull();
  expect(locatePassage(html, html.length, [section])).toBeNull();
});
