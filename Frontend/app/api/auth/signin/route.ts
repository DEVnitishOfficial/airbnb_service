import { NextResponse } from "next/server";
import { z } from "zod";
import { gateway } from "@/lib/api/gateway";
import { userSchema } from "@/lib/api/schemas";
import { signInSchema } from "@/lib/auth-schemas";
import { errorResponse, forbiddenOrigin, isSameOrigin, readBody } from "@/lib/route";
import { forwardedFor, setSession } from "@/lib/session";

// Signs in through the gateway and keeps the token in an httpOnly cookie. The
// browser gets the user, never the token.
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  try {
    const input = await readBody(request, signInSchema);
    const via = await forwardedFor();
    const { data: token } = await gateway("/signin", {
      method: "POST",
      body: input,
      schema: z.string().min(1),
      forwardedFor: via,
    });
    const { data: user } = await gateway("/profile", {
      token,
      schema: userSchema,
      forwardedFor: via,
    });
    await setSession(token);
    return NextResponse.json({ success: true, message: "Signed in", data: user });
  } catch (error) {
    return errorResponse(error);
  }
}
