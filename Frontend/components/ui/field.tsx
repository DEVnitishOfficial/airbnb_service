import { useId, type ComponentProps, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { cn } from "@/lib/cn";

// <Field>: a label, an input, then a hint or an error tied to the input with
// aria-describedby, so screen readers read the message with the field.

type FieldProps = ComponentProps<"input"> & {
  label: string;
  hint?: ReactNode;
  error?: string;
  /** Extra content on the label row, such as "Forgot password?" */
  labelAside?: ReactNode;
};

export const inputClasses =
  "h-12 w-full rounded-md border border-line-input bg-surface px-3.5 text-base text-fg placeholder:text-fg-muted " +
  "transition-[border-color,box-shadow] duration-150 hover:border-line-strong " +
  "focus-visible:border-brand-500 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-brand-100 " +
  "aria-invalid:border-danger-600 aria-invalid:ring-3 aria-invalid:ring-danger-50 disabled:bg-muted";

export function Field({ label, hint, error, labelAside, className, id, ...props }: FieldProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const messageId = `${inputId}-message`;
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={inputId} className="text-sm font-semibold text-fg">
          {label}
        </label>
        {labelAside}
      </div>
      <input
        id={inputId}
        className={inputClasses}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? messageId : undefined}
        {...props}
      />
      {error ? (
        <p id={messageId} className="flex items-center gap-1.5 text-sm text-danger-600">
          <AlertCircle aria-hidden className="size-4 shrink-0" />
          {error}
        </p>
      ) : hint ? (
        <p id={messageId} className="text-sm text-fg-secondary">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
