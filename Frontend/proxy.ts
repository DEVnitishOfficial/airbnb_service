import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/config";

// Pages that need a signed-in guest. Without a session cookie the visitor gets
// a real redirect to sign in, before any of the page renders. The pages check
// the session again, since a cookie can be present but expired.
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const { pathname, search } = request.nextUrl;
  const signIn = new URL("/signin", request.url);
  signIn.searchParams.set("next", `${pathname}${search}`);
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: ["/trips", "/trips/:path*", "/book/:path*"],
};
