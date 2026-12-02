import type { ComponentProps } from "react";

const VARIANTS = {
  primary: "bg-brand-600 text-white hover:bg-brand-700 active:bg-brand-700",
  secondary: "bg-white text-brand-700 ring-1 ring-inset ring-brand-600 hover:bg-brand-50",
  gold: "bg-gold-400 text-ink hover:brightness-95",
  ghost: "text-ink hover:bg-surface",
} as const;

const SIZES = {
  md: "h-11 px-4 text-[0.95rem]", // ≥44px touch target
  lg: "h-12 px-6 text-base",
} as const;

export type ButtonStyle = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES; className?: string };

/** Shared class builder so links can look like buttons too. */
export function buttonClasses({ variant = "primary", size = "md", className = "" }: ButtonStyle = {}): string {
  return [
    "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-colors",
    "disabled:cursor-not-allowed disabled:opacity-50",
    VARIANTS[variant],
    SIZES[size],
    className,
  ].join(" ");
}

export function Button({ variant, size, className, type = "button", ...props }: ComponentProps<"button"> & ButtonStyle) {
  return <button type={type} className={buttonClasses({ variant, size, className })} {...props} />;
}
