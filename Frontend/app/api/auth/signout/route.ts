import { NextResponse } from "next/server";
import { forbiddenOrigin, isSameOrigin } from "@/lib/route";
import { clearSession } from "@/lib/session";

// A form POST from the header's "Sign out" (works without JavaScript).
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbiddenOrigin();
  await clearSession();
  return NextResponse.redirect(new URL("/", request.url), 303);
}
