import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

// <Button> from the design board: primary, secondary, ghost, ghost-inverse
// (on photos and dark surfaces), danger and link, in three sizes.

type Variant = "primary" | "secondary" | "ghost" | "ghost-inverse" | "danger" | "link";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border border-transparent font-semibold " +
  "transition-[background-color,border-color,box-shadow,transform] duration-150 ease-standard active:translate-y-px " +
  "disabled:cursor-not-allowed disabled:border-transparent disabled:bg-muted disabled:text-fg-muted disabled:active:translate-y-0";

const variants: Record<Variant, string> = {
  primary: "bg-action text-fg-inverse hover:bg-action-hover active:bg-action-pressed",
  secondary: "border-line bg-surface text-fg hover:border-line-strong hover:bg-subtle",
  ghost: "bg-transparent text-fg hover:bg-muted",
  "ghost-inverse": "bg-transparent text-fg-inverse hover:bg-white/15",
  danger: "bg-danger-600 text-fg-inverse hover:brightness-95",
  link: "h-auto border-0 bg-transparent p-0 text-link hover:underline underline-offset-4",
};

const sizes: Record<Size, string> = {
  sm: "h-9 px-3 text-sm",
  md: "h-11 px-4 text-base",
  lg: "h-13 px-6 text-lg",
};

export function buttonClasses({
  variant = "primary",
  size = "md",
  className,
}: { variant?: Variant; size?: Size; className?: string } = {}) {
  return cn(base, variants[variant], variant !== "link" && sizes[size], className);
}

type ButtonProps = ComponentProps<"button"> & {
  variant?: Variant;
  size?: Size;
  /** Shows a spinner, keeps the width, and blocks a second submit */
  loading?: boolean;
  icon?: ReactNode;
};

export function Button({
  variant,
  size,
  loading = false,
  icon,
  className,
  children,
  disabled,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      className={buttonClasses({ variant, size, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <Loader2 aria-hidden className="size-4.5 animate-spin motion-reduce:animate-none" />
      ) : (
        icon
      )}
      {children}
    </button>
  );
}

type ButtonLinkProps = ComponentProps<typeof Link> & {
  variant?: Variant;
  size?: Size;
  icon?: ReactNode;
};

export function ButtonLink({
  variant,
  size,
  icon,
  className,
  children,
  ...props
}: ButtonLinkProps) {
  return (
    <Link className={buttonClasses({ variant, size, className })} {...props}>
      {icon}
      {children}
    </Link>
  );
}
