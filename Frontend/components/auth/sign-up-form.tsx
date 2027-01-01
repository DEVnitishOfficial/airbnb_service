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
import { signUpSchema, type SignUpInput } from "@/lib/auth-schemas";
import { postJson } from "@/lib/client-api";
import { useCountdown } from "./use-countdown";

export function SignUpForm({ next }: { next: string }) {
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
  } = useForm<SignUpInput>({ resolver: zodResolver(signUpSchema), mode: "onBlur" });

  async function onSubmit(values: SignUpInput) {
    setFormError(null);
    try {
      await postJson("/api/auth/signup", values);
      router.replace(next);
      router.refresh();
    } catch (error) {
      if (!isApiError(error)) throw error;
      if (error.code === "CONFLICT") {
        setError("email", {
          message: "An account with this email already exists. Sign in instead.",
        });
      } else if (error.code === "RATE_LIMITED") {
        startWait(error.retryAfter ?? 60);
      } else if (error.code === "VALIDATION_FAILED" || error.code === "BAD_REQUEST") {
        setFormError({ title: "Check your details", body: error.details ?? error.message });
      } else {
        setFormError({
          title: "We couldn't create your account",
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
          Wait {waitSeconds} {waitSeconds === 1 ? "second" : "seconds"} before trying again.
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
        label="Username"
        autoComplete="username"
        hint="3 to 20 characters. Shown on your reviews."
        error={errors.username?.message}
        {...register("username")}
      />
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
        autoComplete="new-password"
        hint="At least 8 characters. A short phrase is easy to remember and hard to guess."
        error={errors.password?.message}
        {...register("password")}
      />
      <Button
        type="submit"
        size="lg"
        loading={isSubmitting}
        disabled={waitSeconds > 0}
        className="w-full"
      >
        Create account
      </Button>
      <p className="text-center text-sm text-fg-secondary">
        Already have an account?{" "}
        <Link
          href={next === "/" ? "/signin" : `/signin?next=${encodeURIComponent(next)}`}
          className="font-semibold text-link hover:underline"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
