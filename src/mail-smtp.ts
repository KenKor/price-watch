// The real mailer: one email over SMTP with nodemailer. The SMTP URL (which holds credentials) is used
// only to open the transport, and is never logged or put into an error message here.
import nodemailer from "nodemailer";
import type { MailMessage, Mailer } from "./env.ts";

/** The message the mailer hands to nodemailer. */
export interface SmtpMessage {
  from: string | { name: string; address: string };
  to: string;
  subject: string;
  text: string;
}

/** The part of a nodemailer transport the mailer uses. */
export interface SmtpTransport {
  sendMail(message: SmtpMessage): Promise<unknown>;
}

/** A mailer over SMTP. `makeTransport` opens a transport for an SMTP URL; tests pass nodemailer's JSON transport. */
export function createSmtpMailer(
  makeTransport: (smtpUrl: string) => SmtpTransport = (smtpUrl) => nodemailer.createTransport(smtpUrl),
): Mailer {
  return {
    async send(smtpUrl: string, message: MailMessage) {
      const transport = makeTransport(smtpUrl);
      await transport.sendMail({
        from: message.from.name === undefined ? message.from.address : { name: message.from.name, address: message.from.address },
        to: message.to,
        subject: message.subject,
        text: message.text,
      });
    },
  };
}
