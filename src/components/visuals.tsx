"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { parseColor } from "@/lib/colors";
import { cx } from "./ui";

/* ---------- Score ring ---------- */

const ringTone = (score: number) => (score >= 80 ? "text-good" : score >= 60 ? "text-brand" : "text-warn");

/** Circular score meter. The arc animates whenever the score changes. */
export function ScoreRing({ score, size = 64, label = "Score" }: { score: number; size?: number; label?: string }) {
  const r = 26;
  const c = 2 * Math.PI * r;
  const value = Math.max(0, Math.min(100, Math.round(score)));
  return (
    <div
      role="img"
      aria-label={`${label} ${value} out of 100`}
      className={cx("relative shrink-0", ringTone(value))}
      style={{ width: size, height: size }}
    >
      <svg viewBox="0 0 64 64" className="size-full -rotate-90">
        <circle cx="32" cy="32" r={r} fill="none" stroke="var(--color-line)" strokeWidth="6" />
        <circle
          cx="32"
          cy="32"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="6"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - value / 100)}
          className="transition-[stroke-dashoffset] duration-700 ease-out"
        />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center text-[15px] font-semibold text-ink tabular-nums">
        {value}
      </span>
    </div>
  );
}

/* ---------- Colour swatches ---------- */

export function Swatch({ name, size = "md", showName }: { name: string; size?: "sm" | "md" | "lg"; showName?: boolean }) {
  const { hex } = parseColor(name);
  const dims = { sm: "size-3.5", md: "size-6", lg: "size-10" }[size];
  const dot = (
    <span
      aria-hidden={showName || undefined}
      role={showName ? undefined : "img"}
      aria-label={showName ? undefined : name}
      title={name}
      className={cx("inline-block shrink-0 rounded-full border border-ink/15", dims)}
      style={{ backgroundColor: hex }}
    />
  );
  if (!showName) return dot;
  return (
    <span className="inline-flex flex-col items-center gap-1.5">
      {dot}
      <span className="max-w-16 text-center text-[11px] leading-tight text-muted capitalize">{name}</span>
    </span>
  );
}

/* ---------- Skeletons ---------- */

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx("skeleton rounded-xl", className)} />;
}

export function GridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div role="status" aria-label="Loading" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="rounded-2xl border border-line bg-card p-2">
          <Skeleton className="aspect-square" />
          <Skeleton className="mt-2 h-4 w-3/4" />
          <Skeleton className="mt-1.5 h-3 w-1/2" />
        </div>
      ))}
    </div>
  );
}

/* ---------- Before / after slider ---------- */

/**
 * Drag (or use the arrow keys) to wipe between two images of the same scene.
 * The "after" image sets the frame; "before" is fitted over it.
 */
export function CompareSlider({
  before,
  after,
  beforeAlt,
  afterAlt,
}: {
  before: string;
  after: string;
  beforeAlt: string;
  afterAlt: string;
}) {
  const [pos, setPos] = useState(50);
  const frame = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);

  const move = (clientX: number) => {
    const box = frame.current?.getBoundingClientRect();
    if (box) setPos(Math.max(0, Math.min(100, ((clientX - box.left) / box.width) * 100)));
  };

  return (
    <div
      ref={frame}
      className="relative touch-pan-y overflow-hidden select-none"
      onPointerDown={(e) => {
        dragging.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        move(e.clientX);
      }}
      onPointerMove={(e) => dragging.current && move(e.clientX)}
      onPointerUp={() => (dragging.current = false)}
      onPointerCancel={() => (dragging.current = false)}
    >
      <img src={after} alt={afterAlt} draggable={false} className="block w-full" />
      <img
        src={before}
        alt={beforeAlt}
        draggable={false}
        className="absolute inset-0 size-full object-cover object-top"
        style={{ clipPath: `inset(0 ${100 - pos}% 0 0)` }}
      />
      <span className="pointer-events-none absolute top-2 left-2 rounded-full bg-ink/65 px-2 py-0.5 text-[11px] font-medium text-white">
        Before
      </span>
      <span className="pointer-events-none absolute top-2 right-2 rounded-full bg-ink/65 px-2 py-0.5 text-[11px] font-medium text-white">
        After
      </span>
      <div className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.25)]" style={{ left: `${pos}%` }} />
      <input
        type="range"
        min={0}
        max={100}
        value={Math.round(pos)}
        onChange={(e) => setPos(Number(e.target.value))}
        aria-label="Reveal before or after"
        className="compare-range absolute inset-x-0 top-1/2 m-0 h-11 w-full -translate-y-1/2 cursor-ew-resize appearance-none bg-transparent"
      />
    </div>
  );
}

/* ---------- Toasts ---------- */

type Toast = { id: number; text: string; tone: "good" | "error" };
const ToastContext = createContext<((text: string, tone?: Toast["tone"]) => void) | null>(null);

/** Brief confirmation messages ("Saved", "Removed") that do not interrupt. */
export function useToast() {
  const push = useContext(ToastContext);
  if (!push) throw new Error("useToast must be used inside ToastProvider");
  return push;
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const push = useCallback((text: string, tone: Toast["tone"] = "good") => {
    const id = next.current++;
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
    timers.current.push(setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), 3200));
  }, []);

  return (
    <ToastContext value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((t) => (
          <p
            key={t.id}
            className={cx(
              "toast-in rounded-full px-4 py-2 text-sm font-medium text-white shadow-lg",
              t.tone === "good" ? "bg-ink" : "bg-bad",
            )}
          >
            {t.text}
          </p>
        ))}
      </div>
    </ToastContext>
  );
}
