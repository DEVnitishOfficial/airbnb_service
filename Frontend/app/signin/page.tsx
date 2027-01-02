import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignInForm } from "@/components/auth/sign-in-form";
import { Alert, Skeleton } from "@/components/ui/misc";
import { safeNext } from "@/lib/safe-redirect";

export const metadata: Metadata = { title: "Sign in" };

export default function SignInPage({ searchParams }: PageProps<"/signin">) {
  return (
    <AuthShell title="Welcome back" subtitle="Sign in to book stays and see your trips.">
      <Suspense fallback={<Skeleton className="h-80 rounded-lg" />}>
        <Form searchParams={searchParams} />
      </Suspense>
    </AuthShell>
  );
}

async function Form({ searchParams }: { searchParams: PageProps<"/signin">["searchParams"] }) {
  const { next, created } = await searchParams;
  return (
    <>
      {created === "1" ? (
        <Alert tone="success" role="status" title="Your account is ready" className="mb-5">
          Sign in with the email and password you just chose.
        </Alert>
      ) : null}
      <SignInForm next={safeNext(Array.isArray(next) ? next[0] : next)} />
    </>
  );
}
