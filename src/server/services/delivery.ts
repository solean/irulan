import { randomUUID } from "node:crypto";

import nodemailer from "nodemailer";
import { desc, eq } from "drizzle-orm";
import { z } from "zod";

import type { DeliveryRecord } from "../../shared/types";
import { db } from "../db/client";
import { deliveries } from "../db/schema";
import { AppError } from "../errors";
import { getBookRecord } from "./books";
import { getBookshelfRecord } from "./bookshelves";
import { getDefaultKindleEmail, getSmtpPassword, getSmtpSettings } from "./settings";

const emailSchema = z.string().trim().email();

type DeliveryRow = typeof deliveries.$inferSelect;

const serializeDelivery = (delivery: DeliveryRow): DeliveryRecord => ({
  id: delivery.id,
  bookshelfId: delivery.bookshelfId ?? null,
  recipientEmail: delivery.recipientEmail,
  status: delivery.status,
  errorMessage: delivery.errorMessage,
  smtpMessageId: delivery.smtpMessageId,
  createdAt: delivery.createdAt.toISOString(),
  sentAt: delivery.sentAt ? delivery.sentAt.toISOString() : null,
});

const requireTransport = () => {
  const smtp = getSmtpSettings();

  if (!smtp.configured || !smtp.host || !smtp.from) {
    throw new AppError(400, "SMTP is not configured. Add the SMTP settings first.");
  }

  return nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: smtp.user
      ? {
          user: smtp.user,
          pass: getSmtpPassword() ?? "",
        }
      : undefined,
  });
};

const resolveRecipient = (recipientEmail?: string | null, bookshelfId?: string | null) => {
  const bookshelf = bookshelfId?.trim() ? getBookshelfRecord(bookshelfId.trim()) : null;
  const candidate = recipientEmail?.trim() || bookshelf?.kindleEmail?.trim() || getDefaultKindleEmail();
  if (!candidate) {
    throw new AppError(400, "Add a Kindle email address before sending a book.");
  }
  return {
    bookshelfId: bookshelf?.id ?? null,
    recipient: emailSchema.parse(candidate),
  };
};

const attachmentName = (filename: string) =>
  filename.toLowerCase().endsWith(".epub") ? filename : `${filename}.epub`;

export const listDeliveriesForBook = (bookId: string) =>
  db
    .select()
    .from(deliveries)
    .where(eq(deliveries.bookId, bookId))
    .orderBy(desc(deliveries.createdAt))
    .all()
    .map(serializeDelivery);

export const sendBookToKindle = async (
  bookId: string,
  {
    bookshelfId,
    recipientEmail,
  }: {
    bookshelfId?: string | null;
    recipientEmail?: string | null;
  } = {},
) => {
  const book = getBookRecord(bookId);
  const deliveryTarget = resolveRecipient(recipientEmail, bookshelfId);
  const createdAt = new Date();
  const deliveryId = randomUUID();

  const pending: DeliveryRow = {
    id: deliveryId,
    bookId,
    bookshelfId: deliveryTarget.bookshelfId,
    recipientEmail: deliveryTarget.recipient,
    status: "pending",
    createdAt,
    sentAt: null,
    smtpMessageId: null,
    errorMessage: null,
  };
  db.insert(deliveries).values(pending).run();

  let smtpMessageId: string;
  try {
    const smtp = getSmtpSettings();
    const transporter = requireTransport();
    const result = await transporter.sendMail({
      from: smtp.from,
      to: deliveryTarget.recipient,
      subject: `Send to Kindle: ${book.title}`,
      text: [
        `Attached is "${book.title}" by ${book.author}.`,
        "",
        "Amazon still requires this sender to be on your approved personal document sender list.",
      ].join("\n"),
      attachments: [
        {
          filename: attachmentName(book.sourceFilename),
          path: book.filePath,
          contentType: "application/epub+zip",
        },
      ],
    });

    smtpMessageId = result.messageId;
  } catch (error) {
    db.update(deliveries)
      .set({
        status: "failed",
        errorMessage: error instanceof Error ? error.message : "Unknown SMTP failure.",
      })
      .where(eq(deliveries.id, deliveryId))
      .run();

    throw new AppError(
      502,
      error instanceof Error ? error.message : "The email could not be sent.",
    );
  }

  // SMTP has accepted the attachment. Only the history write is safe to retry.
  const receipt = { status: "sent" as const, sentAt: new Date(), smtpMessageId };
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const saved = db.update(deliveries)
        .set(receipt)
        .where(eq(deliveries.id, deliveryId))
        .returning()
        .get();
      if (saved) return serializeDelivery(saved);
      // The book or delivery was removed while SMTP was in flight.
      break;
    } catch (error) {
      if (attempt === 1) console.warn("Could not save accepted Kindle delivery.", error);
    }
  }
  return { ...serializeDelivery({ ...pending, ...receipt }), historySaved: false };
};

export const sendTestEmail = async (recipientEmail: string) => {
  const recipient = emailSchema.parse(recipientEmail.trim());
  const smtp = getSmtpSettings();
  const transporter = requireTransport();

  await transporter.sendMail({
    from: smtp.from,
    to: recipient,
    subject: "Irulan SMTP test",
    text: "SMTP is configured and Irulan can send mail.",
  });
};
