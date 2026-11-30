import { Resend } from 'resend';
import { config } from '../../config/index.js';

// The only file that talks to Resend. Modules call sendEmail and never import
// Resend, so changing the email provider touches this file only.
// One client for the whole process: the key does not change at runtime.
const resend = new Resend(config.email.resendApiKey);

// Sends a plain-text email. Resend does not throw when it refuses an email: it
// returns { data, error }. Turning that error into a thrown Error means a
// caller cannot miss a failure, and Express 5 forwards it to the error handler.
// A plain Error, not AppError: the failure is ours, so the client gets a
// generic 500 and Resend's details (the cause) only reach the server log.
export const sendEmail = async (to, subject, content) => {
  const { data, error } = await resend.emails.send({
    from: config.email.from,
    to,
    subject,
    text: content,
  });

  if (error) {
    throw new Error('Sending email failed', { cause: error });
  }

  return data;
};
