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
  password: z.string().min(8, "Use at least 8 characters").max(72, "Use at most 72 characters"),
});
export type SignUpInput = z.infer<typeof signUpSchema>;
