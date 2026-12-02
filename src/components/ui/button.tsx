import type { ComponentProps } from "react";

const VARIANTS = {
  primary: "bg-forest-700 text-white hover:bg-forest-900",
  secondary: "bg-white text-forest-700 ring-1 ring-inset ring-forest-700/30 hover:ring-forest-700",
  gold: "bg-taxi-400 text-ink hover:bg-[#ffd24d] shadow-[inset_0_-3px_0_rgba(0,0,0,0.12)]",
  ghost: "text-ink hover:bg-mist",
} as const;

const SIZES = {
  md: "h-11 px-4 text-[0.95rem]", // ≥44px touch target
  lg: "h-13 px-6 text-base",
} as const;

export type ButtonStyle = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES; className?: string };

/** Shared class builder so links can look like buttons too. */
export function buttonClasses({ variant = "primary", size = "md", className = "" }: ButtonStyle = {}): string {
  return [
    "inline-flex items-center justify-center gap-2 rounded-[var(--radius-control)] font-bold transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-50",
    VARIANTS[variant],
    SIZES[size],
    className,
  ].join(" ");
}

export function Button({ variant, size, className, type = "button", ...props }: ComponentProps<"button"> & ButtonStyle) {
  return <button type={type} className={buttonClasses({ variant, size, className })} {...props} />;
}
