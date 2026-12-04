import { z } from "zod";

export const registrationPasswordSchema = z.string().superRefine((password, context) => {
  const addIssue = (message: string) =>
    context.addIssue({ code: z.ZodIssueCode.custom, message });

  if (Array.from(password).length < 8) {
    addIssue("Use at least 8 characters.");
  }
  if (!/[A-Z]/.test(password)) {
    addIssue("Include at least one uppercase letter (A-Z).");
  }
  if (!/[a-z]/.test(password)) {
    addIssue("Include at least one lowercase letter (a-z).");
  }
  if (!/[0-9]/.test(password)) {
    addIssue("Include at least one number (0-9).");
  }
  if (!/[^\p{L}\p{N} ]/u.test(password)) {
    addIssue("Include a special character; a space does not count.");
  }
  if (new TextEncoder().encode(password).length > 72) {
    addIssue("Use no more than 72 UTF-8 bytes.");
  }
});
