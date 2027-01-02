"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { isApiError } from "@/lib/api/errors";
import { signInSchema, type SignInInput } from "@/lib/auth-schemas";
import { postJson } from "@/lib/client-api";
import { useCountdown } from "./use-countdown";

// Sign in (screens-auth.html). Wrong password and unknown email get the same
// message (the API does not say which), and a rate limit shows a countdown.

export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<{
    title: string;
    body?: string;
    reference?: string;
  } | null>(null);
  const [waitSeconds, startWait] = useCountdown();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({ resolver: zodResolver(signInSchema), mode: "onBlur" });

  async function onSubmit(values: SignInInput) {
    setFormError(null);
    try {
      await postJson("/api/auth/signin", values);
      router.replace(next);
      router.refresh();
    } catch (error) {
      if (!isApiError(error)) throw error;
      if (error.code === "UNAUTHORIZED") {
        // Focus moves to the field, so a screen reader reads the message with it
        setError(
          "password",
          { message: "That email and password don't match. Check both and try again." },
          { shouldFocus: true },
        );
      } else if (error.code === "RATE_LIMITED") {
        startWait(error.retryAfter ?? 60);
      } else if (error.code === "VALIDATION_FAILED" || error.code === "BAD_REQUEST") {
        setFormError({ title: "Check your details", body: error.details ?? error.message });
      } else {
        setFormError({
          title: "We couldn't sign you in",
          body: "Something went wrong on our side. Try again in a moment.",
          reference: error.reference,
        });
      }
    }
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} noValidate className="grid gap-5">
      {waitSeconds > 0 ? (
        <Alert tone="warning" role="alert" title="Too many attempts">
          For your security, wait {waitSeconds} {waitSeconds === 1 ? "second" : "seconds"} before
          trying again.
        </Alert>
      ) : null}
      {formError ? (
        <Alert tone="danger" role="alert" title={formError.title}>
          {formError.body}
          {formError.reference ? (
            <span className="block font-mono text-xs">
              Reference {formError.reference.slice(0, 13)}
            </span>
          ) : null}
        </Alert>
      ) : null}
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        inputMode="email"
        error={errors.email?.message}
        {...register("email")}
      />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        error={errors.password?.message}
        labelAside={
          <span className="text-sm text-fg-muted" title="Password reset is coming">
            Forgot password?
          </span>
        }
        {...register("password")}
      />
      <Button
        type="submit"
        size="lg"
        loading={isSubmitting}
        disabled={waitSeconds > 0}
        className="w-full"
      >
        Sign in
      </Button>
      <p className="text-center text-sm text-fg-secondary">
        New to Staywise?{" "}
        <Link
          href={next === "/" ? "/signup" : `/signup?next=${encodeURIComponent(next)}`}
          className="font-semibold text-link hover:underline"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
