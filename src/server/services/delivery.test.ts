import { sql } from "drizzle-orm";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { app } from "../app";
import * as client from "../db/client";
import { books, deliveries } from "../db/schema";
import { listDeliveriesForBook } from "./delivery";
import { saveSmtpSettings } from "./settings";

const sendMail = vi.hoisted(() => vi.fn());
vi.mock("nodemailer", () => ({ default: { createTransport: () => ({ sendMail }) } }));

await client.initializeDatabase();
client.ensureSchema();
saveSmtpSettings({
  from: "sender@example.com", host: "smtp.example.com", port: 587, user: "", secure: false,
});
client.db.insert(books).values({
  id: "book", title: "Test Book", author: "Author", filePath: "original.epub",
  fileHash: "hash", fileSizeBytes: 42, sourceFilename: "book.epub", importedAt: new Date(),
}).run();

const send = () => app.request("/api/books/book/send", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ recipientEmail: "reader@example.com" }),
});

beforeEach(() => {
  sendMail.mockReset().mockResolvedValue({ messageId: "accepted-id" });
  client.db.delete(deliveries).run();
});

afterEach(() => {
  vi.restoreAllMocks();
  client.db.run(sql.raw("DROP TRIGGER IF EXISTS block_receipt"));
  expect(sendMail).toHaveBeenCalledOnce();
});

test("reports an SMTP rejection and records the failure", async () => {
  sendMail.mockRejectedValueOnce(new Error("Mail rejected"));
  const response = await send();
  expect(response.status).toBe(502);
  expect(await response.json()).toEqual({ error: "Mail rejected" });
  expect(listDeliveriesForBook("book")).toMatchObject([
    { status: "failed", errorMessage: "Mail rejected", smtpMessageId: null },
  ]);
});

test("retries a transient database error without sending again", async () => {
  const writes = vi.spyOn(client.db, "update").mockImplementationOnce(() => {
    throw new Error("Transient failure");
  });
  const response = await send();
  expect(response.status).toBe(200);
  expect(writes).toHaveBeenCalledTimes(2);
  const [saved] = listDeliveriesForBook("book");
  expect(saved).toMatchObject({ status: "sent", smtpMessageId: "accepted-id" });
  expect(await response.json()).toEqual({ delivery: saved });
});

test("returns the accepted receipt with a warning when history cannot be saved", async () => {
  client.db.run(sql.raw(`
    CREATE TRIGGER block_receipt BEFORE UPDATE ON deliveries WHEN NEW.status = 'sent'
    BEGIN SELECT RAISE(ABORT, 'receipt blocked'); END;
  `));
  const response = await send();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    delivery: {
      status: "sent", historySaved: false, smtpMessageId: "accepted-id", sentAt: expect.any(String),
    },
  });
  expect(listDeliveriesForBook("book")).toMatchObject([{ status: "pending", errorMessage: null }]);
});

test("preserves acceptance if the delivery disappears while sending", async () => {
  sendMail.mockImplementationOnce(async () => {
    client.db.delete(deliveries).run();
    return { messageId: "accepted-id" };
  });
  const response = await send();
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    delivery: { status: "sent", historySaved: false, smtpMessageId: "accepted-id" },
  });
  expect(listDeliveriesForBook("book")).toEqual([]);
});
