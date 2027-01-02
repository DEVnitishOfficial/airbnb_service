"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { Clock } from "lucide-react";
import { cn } from "@/lib/cn";
import { useNowSeconds } from "@/lib/use-now";

/** Seconds left as "09:42" */
export function formatCountdown(seconds: number): string {
  const s = Math.max(0, seconds);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

/** Whole seconds left until the deadline, rounded so it never reads 0 before the hold ends */
export function secondsLeft(expiresAt: string, nowSeconds: number): number {
  return Math.ceil(Date.parse(expiresAt) / 1000) - nowSeconds;
}

// While the page still shows the hold after it ended (the server's clock is
// behind ours), ask again a few times, then leave it to the next visit
export const EXPIRY_RETRY_MS = 2000;
export const EXPIRY_RETRIES = 5;

// "Your rooms are held for 09:42." When the time runs out the page is
// re-rendered on the server, which then shows that the hold has ended and
// drops this timer.
export function HoldTimer({ expiresAt }: { expiresAt: string }) {
  const router = useRouter();
  const now = useNowSeconds();
  const left = now === null ? null : secondsLeft(expiresAt, now);
  const ended = left !== null && left <= 0;

  useEffect(() => {
    if (!ended) return;
    router.refresh();
    let tries = 1;
    const retry = setInterval(() => {
      router.refresh();
      if (++tries >= EXPIRY_RETRIES) clearInterval(retry);
    }, EXPIRY_RETRY_MS);
    return () => clearInterval(retry);
  }, [ended, router]);

  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md px-4 py-3 text-sm",
        left !== null && left < 120
          ? "bg-warning-50 text-warning-600"
          : "bg-brand-50 text-brand-800",
      )}
    >
      <Clock aria-hidden className="size-4 shrink-0" />
      {/* Announced once, not every second: screen readers get the minute */}
      <span>
        Your rooms are held for{" "}
        <b className="font-mono tabular-nums" aria-hidden>
          {left === null ? "--:--" : formatCountdown(left)}
        </b>
        <span className="sr-only">
          {left === null ? "a few minutes" : `${Math.max(1, Math.ceil(left / 60))} more minutes`}
        </span>
        . Finish booking before the timer ends.
      </span>
    </div>
  );
}
