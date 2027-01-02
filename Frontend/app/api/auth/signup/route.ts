import { NextResponse } from "next/server";
import { z } from "zod";
import { gateway } from "@/lib/api/gateway";
import { userSchema } from "@/lib/api/schemas";
import { signUpSchema } from "@/lib/auth-schemas";
import { errorResponse, forbiddenOrigin, isSameOrigin, readBody } from "@/lib/route";
import { setSession } from "@/lib/session";

// Creates the account, then signs straight in, so a new guest lands signed in.
// `signedIn: false` means the account exists but the sign-in step failed.
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const input = await readBody(request, signUpSchema);
    const { data: user } = await gateway("/signup", {
      method: "POST",
      body: input,
      schema: userSchema.partial({ email: true }),
    });
    const account = { ...user, email: input.email };
    try {
      const { data: token } = await gateway("/signin", {
        method: "POST",
        body: { email: input.email, password: input.password },
        schema: z.string().min(1),
      });
      await setSession(token);
    } catch {
      // The account is created either way. If signing in fails (a timeout, the
      // sign-in rate limit), say so, rather than an error that invites a second
      // sign-up, which would answer "email taken".
      return NextResponse.json(
        {
          success: true,
          message: "Account created. Sign in to continue.",
          data: { ...account, signedIn: false },
        },
        { status: 201 },
      );
    }
    return NextResponse.json(
      { success: true, message: "Account created", data: { ...account, signedIn: true } },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
