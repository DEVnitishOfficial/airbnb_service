import { z } from "zod";

// The same rules as the gateway's sign-up and sign-in validation, so the form
// catches mistakes before the request, and the server checks them again.

export const signInSchema = z.object({
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  password: z.string().min(8, "Passwords are at least 8 characters"),
});
export type SignInInput = z.infer<typeof signInSchema>;

export const signUpSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Use at least 3 characters")
    .max(20, "Use at most 20 characters"),
  email: z.email("Enter a valid email address").trim().toLowerCase(),
  // bcrypt, which the gateway hashes with, reads at most 72 bytes: 72 letters,
  // but only 36 accented ones or 18 emoji
  password: z
    .string()
    .min(8, "Use at least 8 characters")
    .refine(
      (password) => new TextEncoder().encode(password).length <= 72,
      "That password is too long. Use a shorter one (at most 72 letters, fewer with accents or emoji).",
    ),
});
export type SignUpInput = z.infer<typeof signUpSchema>;
