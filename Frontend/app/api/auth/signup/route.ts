import { NextResponse } from "next/server";
import { z } from "zod";
import { gateway } from "@/lib/api/gateway";
import { userSchema } from "@/lib/api/schemas";
import { signUpSchema } from "@/lib/auth-schemas";
import { errorResponse, forbiddenOrigin, isSameOrigin, readBody } from "@/lib/route";
import { forwardedFor, setSession } from "@/lib/session";

// Creates the account, then signs straight in, so a new guest lands signed in.
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const input = await readBody(request, signUpSchema);
    const via = await forwardedFor();
    const { data: user } = await gateway("/signup", {
      method: "POST",
      body: input,
      schema: userSchema.partial({ email: true }),
      forwardedFor: via,
    });
    const { data: token } = await gateway("/signin", {
      method: "POST",
      body: { email: input.email, password: input.password },
      schema: z.string().min(1),
      forwardedFor: via,
    });
    await setSession(token);
    return NextResponse.json(
      { success: true, message: "Account created", data: { ...user, email: input.email } },
      { status: 201 },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
