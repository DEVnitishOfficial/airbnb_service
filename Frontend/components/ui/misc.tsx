import type { ComponentProps, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Star, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { formatRating } from "@/lib/format";

// Small components from the design board: badge, rating, alert, skeleton, logo.

type Tone = "neutral" | "brand" | "success" | "warning" | "danger" | "premium";

const badgeTones: Record<Tone, string> = {
  neutral: "bg-muted text-fg-secondary",
  brand: "bg-brand-50 text-brand-800",
  success: "bg-success-50 text-success-600",
  warning: "bg-warning-50 text-warning-600",
  danger: "bg-danger-50 text-danger-600",
  premium: "bg-accent-100 text-accent-700",
};

export function Badge({
  tone = "neutral",
  className,
  ...props
}: ComponentProps<"span"> & { tone?: Tone }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold",
        badgeTones[tone],
        className,
      )}
      {...props}
    />
  );
}

/** "★ 4.86 (312)", or "New" when there is no rating yet. */
export function Rating({
  value,
  count,
  className,
}: {
  value?: number | null;
  count?: number | null;
  className?: string;
}) {
  if (value == null || !Number.isFinite(value) || value <= 0) {
    return <Badge className={className}>New</Badge>;
  }
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-semibold text-fg", className)}>
      <Star aria-hidden className="size-4 fill-accent-500 stroke-accent-500" />
      <span>
        <span className="sr-only">Rated </span>
        {formatRating(value)}
        <span className="sr-only"> out of 5</span>
      </span>
      {count ? <span className="font-normal text-fg-muted">({count})</span> : null}
    </span>
  );
}

/** Five stars for one review, with the score as text for screen readers. */
export function Stars({ value }: { value: number }) {
  return (
    <span className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          aria-hidden
          className={cn(
            "size-4",
            n <= value ? "fill-accent-500 stroke-accent-500" : "fill-muted stroke-line",
          )}
        />
      ))}
      <span className="sr-only">Rated {value} out of 5</span>
    </span>
  );
}

const alertTones = {
  info: { box: "border-info-600/25 bg-info-50", icon: Info, iconClass: "text-info-600" },
  success: {
    box: "border-success-600/25 bg-success-50",
    icon: CheckCircle2,
    iconClass: "text-success-600",
  },
  warning: {
    box: "border-warning-600/25 bg-warning-50",
    icon: AlertTriangle,
    iconClass: "text-warning-600",
  },
  danger: { box: "border-danger-600/25 bg-danger-50", icon: XCircle, iconClass: "text-danger-600" },
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  className,
  role,
}: {
  tone?: keyof typeof alertTones;
  title: ReactNode;
  children?: ReactNode;
  className?: string;
  role?: "alert" | "status";
}) {
  const { box, icon: Icon, iconClass } = alertTones[tone];
  return (
    <div role={role} className={cn("flex gap-3 rounded-md border p-4 text-sm", box, className)}>
      <Icon aria-hidden className={cn("mt-0.5 size-5 shrink-0", iconClass)} />
      <div className="grid gap-1">
        <strong className="font-semibold text-fg">{title}</strong>
        {children ? <div className="text-fg-secondary">{children}</div> : null}
      </div>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "animate-pulse rounded-sm bg-neutral-100 motion-reduce:animate-none",
        className,
      )}
    />
  );
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-8 place-items-center rounded-[9px] bg-brand-700 text-fg-inverse",
        className,
      )}
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M3 10.5 12 3l9 7.5" />
        <path d="M5 9.5V21h14V9.5" />
        <path d="M10 21v-6h4v6" />
      </svg>
    </span>
  );
}

/** A photo placeholder, chosen from the id so each hotel keeps its look. */
const PLACEHOLDERS = ["ph-sea", "ph-dusk", "ph-city", "ph-desert", "ph-alps", "ph-forest"] as const;
export function placeholderFor(id: number): string {
  return PLACEHOLDERS[Math.abs(id) % PLACEHOLDERS.length];
}
