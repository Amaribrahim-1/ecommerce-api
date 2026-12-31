import { Resend } from 'resend';
import { config } from '../../config/index.js';

// The only file that talks to Resend. Modules call sendEmail and never import
// Resend, so changing the email provider touches this file only.
// One client for the whole process: the key does not change at runtime.
const resend = new Resend(config.email.resendApiKey);

let isSendingEnabled = true;

// Turns every email off, until this process ends. For a script that calls the
// services and must not write to anybody (scripts/seed.js): the services do not
// know about it, and nobody has to touch the API key in .env.
// The server never calls it. It refuses in production anyway, so a mistake can
// never leave real customers without their emails.
export const disableEmails = () => {
  if (config.isProduction) {
    throw new Error('Emails cannot be turned off in production');
  }
  isSendingEnabled = false;
};

// Sends an email: the plain text, and an HTML version when one is given (for a
// button; mail apps that do not show HTML use the text). Resend does not throw when it refuses an email: it
// returns { data, error }. Turning that error into a thrown Error means a
// caller cannot miss a failure, and Express 5 forwards it to the error handler.
// A plain Error, not AppError: the failure is ours, so the client gets a
// generic 500 and Resend's details (the cause) only reach the server log.
// Returns null when emails are turned off: Resend is not called at all.
export const sendEmail = async (to, subject, content, html) => {
  if (!isSendingEnabled) return null;

  const { data, error } = await resend.emails.send({
    from: config.email.from,
    to,
    subject,
    text: content,
    ...(html && { html }),
  });

  if (error) {
    throw new Error('Sending email failed', { cause: error });
  }

  return data;
};
