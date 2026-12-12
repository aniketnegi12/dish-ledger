import { Router } from "express";
import { audit } from "../db.js";
import { handler, requireText } from "../utils.js";

export const contactRouter = Router();

/**
 * Messages from the Contact button go to the shop owner's inbox.
 *
 * Delivery uses Resend (https://resend.com) when RESEND_API_KEY is set. The
 * reply-to address is the person who sent the message, so a reply lands in
 * their inbox, not the app's.
 */
const TO = process.env.CONTACT_EMAIL || "aniketnegi545@gmail.com";
const FROM = process.env.CONTACT_FROM || "Dish Ledger <onboarding@resend.dev>";

async function sendMail({ subject, text, replyTo }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return { sent: false, reason: "email not configured" };

  const response = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      from: FROM,
      to: [TO],
      subject,
      text,
      ...(replyTo ? { reply_to: replyTo } : {}),
    }),
  });

  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    return { sent: false, reason: `mail service said ${response.status} ${detail}`.trim() };
  }
  return { sent: true };
}

contactRouter.post(
  "/",
  handler(async (req, res) => {
    const user = req.user;
    const subject = requireText(req.body?.subject, "subject", { max: 120, label: "Subject" });
    const message = requireText(req.body?.message, "message", { max: 2000, label: "Message" });
    if (message.length < 10) {
      throw Object.assign(new Error("Message must be at least 10 characters."), {
        status: 400,
        fields: { message: "Add a little more detail" },
      });
    }

    const text = [
      `From: ${user.display_name} (${user.username})`,
      user.email ? `Email: ${user.email}` : "Email: not set on the account",
      "",
      message,
    ].join("\n");

    const result = await sendMail({
      subject: `[Dish Ledger] ${subject}`,
      text,
      replyTo: user.email || undefined,
    });

    await audit({
      entity: "contact",
      entityId: null,
      action: "send",
      summary: `Message sent to support: ${subject}`,
      actorId: user.id,
      ownerId: user.id,
    });

    res.status(result.sent ? 200 : 503).json({
      ok: result.sent,
      sent: result.sent,
      error: result.sent ? undefined : "The mail service is not set up yet.",
      reason: result.reason,
    });
  }),
);
