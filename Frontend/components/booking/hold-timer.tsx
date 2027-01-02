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

// "Your rooms are held for 09:42." When the time runs out the page is
// re-rendered on the server, which then shows that the hold has ended.
export function HoldTimer({ expiresAt }: { expiresAt: string }) {
  const router = useRouter();
  const now = useNowSeconds();
  const left = now === null ? null : Math.floor(Date.parse(expiresAt) / 1000) - now;
  const ended = left !== null && left <= 0;

  useEffect(() => {
    if (ended) router.refresh();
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
