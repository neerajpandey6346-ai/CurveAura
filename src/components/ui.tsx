import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(" ");

export function Spinner({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx(
        "inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent",
        className,
      )}
    />
  );
}

const BUTTON_VARIANTS = {
  primary: "bg-brand text-white hover:bg-brand-dark",
  secondary: "border border-line bg-card text-ink hover:border-brand",
  ghost: "text-brand hover:bg-brand-soft",
  danger: "bg-bad text-white hover:opacity-90",
};

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: keyof typeof BUTTON_VARIANTS;
  loading?: boolean;
  size?: "sm" | "md";
};

export function Button({ variant = "primary", loading, size = "md", className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-full font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55",
        size === "sm" ? "min-h-9 px-3.5 text-sm" : "min-h-11 px-5 text-[15px]",
        BUTTON_VARIANTS[variant],
        className,
      )}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  );
}

const CONTROL =
  "block min-h-11 w-full rounded-xl border border-line bg-card px-3.5 text-[15px] text-ink placeholder:text-muted/70 focus:border-brand";

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...rest} className={cx(CONTROL, className)} />;
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select {...rest} className={cx(CONTROL, "appearance-auto capitalize", className)}>
      {children}
    </select>
  );
}

/** A toggleable pill. Selection is conveyed by aria-pressed and a check mark, not colour alone. */
export function Chip({
  selected,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { selected?: boolean }) {
  return (
    <button
      type="button"
      aria-pressed={selected ?? false}
      {...rest}
      className={cx(
        "inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm capitalize transition-colors",
        selected ? "border-brand bg-brand text-white" : "border-line bg-card text-ink hover:border-brand",
      )}
    >
      {selected && <span aria-hidden="true">✓</span>}
      {children}
    </button>
  );
}

export function Card({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("rounded-2xl border border-line bg-card p-4 sm:p-5", className)}>{children}</div>;
}

export function Notice({ tone = "error", children }: { tone?: "error" | "info" | "good"; children: ReactNode }) {
  const styles = {
    error: "border-bad/30 bg-bad-soft text-bad",
    info: "border-line bg-brand-soft text-ink",
    good: "border-good/30 bg-good-soft text-good",
  };
  return (
    <p role={tone === "error" ? "alert" : "status"} className={cx("rounded-xl border px-3.5 py-2.5 text-sm", styles[tone])}>
      {children}
    </p>
  );
}

export function PageTitle({ title, sub, action }: { title: string; sub?: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-5 flex items-start justify-between gap-3">
      <div>
        <h1 className="font-display text-2xl font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-sm text-muted">{sub}</p>}
      </div>
      {action}
    </div>
  );
}

export function Loading({ label = "Loading…" }: { label?: string }) {
  return (
    <p role="status" className="flex items-center justify-center gap-2 py-16 text-sm text-muted">
      <Spinner /> {label}
    </p>
  );
}
