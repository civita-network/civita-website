"use client";

import type { ComponentProps, ReactNode } from "react";
import type { ActionResult } from "@/lib/auth/actions";

const inputClass =
  "mt-1 block min-h-11 w-full rounded-md border border-border bg-surface px-3 py-2 text-slate aria-[invalid=true]:border-red-700";

export function TextField({
  label,
  name,
  error,
  hint,
  ...props
}: ComponentProps<"input"> & { label: string; name: string; error?: string; hint?: ReactNode }) {
  const describedBy = [hint ? `${name}-hint` : null, error ? `${name}-error` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-semibold text-primary">
        {label}
      </label>
      {hint && (
        <p id={`${name}-hint`} className="mt-1 text-sm text-muted">
          {hint}
        </p>
      )}
      <input id={name} name={name} aria-invalid={error ? true : undefined} aria-describedby={describedBy} className={inputClass} {...props} />
      {error && (
        <p id={`${name}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  label,
  name,
  error,
  options,
  ...props
}: ComponentProps<"select"> & { label: string; name: string; error?: string; options: { value: string; label: string }[] }) {
  return (
    <div>
      <label htmlFor={name} className="block text-sm font-semibold text-primary">
        {label}
      </label>
      <select id={name} name={name} aria-invalid={error ? true : undefined} aria-describedby={error ? `${name}-error` : undefined} className={inputClass} {...props}>
        <option value="">Select…</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {error && (
        <p id={`${name}-error`} className="mt-1 text-sm text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}

export function CheckboxField({
  name,
  error,
  children,
  ...props
}: ComponentProps<"input"> & { name: string; error?: string; children: ReactNode }) {
  return (
    <div>
      <label className="flex items-start gap-3 text-sm leading-relaxed text-slate">
        <input type="checkbox" name={name} aria-invalid={error ? true : undefined} className="mt-1 size-4 shrink-0 accent-accent" {...props} />
        <span>{children}</span>
      </label>
      {error && <p className="mt-1 text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function SubmitButton({
  children,
  pending,
  variant = "primary",
}: {
  children: ReactNode;
  pending: boolean;
  variant?: "primary" | "danger";
}) {
  const colors =
    variant === "danger" ? "border-transparent bg-red-700 text-surface hover:bg-red-800" : "border-transparent bg-accent text-surface hover:bg-primary";
  return (
    <button
      type="submit"
      disabled={pending}
      className={`inline-flex min-h-11 items-center justify-center rounded-md border px-4 py-2 text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-50 ${colors}`}
    >
      {pending ? "Working…" : children}
    </button>
  );
}

export function FormMessage({ state }: { state: ActionResult | null }) {
  if (!state?.message) return null;
  return (
    <p role={state.ok ? "status" : "alert"} className={`rounded-md border px-4 py-3 text-sm ${state.ok ? "border-border bg-lavender text-primary" : "border-red-200 bg-red-50 text-red-800"}`}>
      {state.message}
    </p>
  );
}
