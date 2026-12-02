"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import type { ActionResult } from "@/lib/auth/types";
import { FormMessage, SubmitButton, TextField } from "./fields";

// Name of an account operation handled by POST /api/account/<operation>.
type Action = string;

// Submits the form to the account API without a page reload, so entered values
// survive validation errors. Rate-limited requests receive HTTP 429.
function useAccountAction(operation: Action) {
  const [state, setState] = useState<ActionResult | null>(null);
  const [pending, setPending] = useState(false);
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    try {
      const response = await fetch(`/api/account/${operation}`, {
        method: "POST",
        body: new FormData(event.currentTarget),
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      const result = (await response.json()) as ActionResult;
      if (result.ok && result.redirect) {
        window.location.assign(result.redirect);
        return;
      }
      setState(result);
    } catch {
      setState({ ok: false, message: "Account services are temporarily unavailable. Try again later." });
    }
    setPending(false);
  };
  return { state, pending, onSubmit, errors: state?.errors ?? {} };
}

function Form({ onSubmit, children }: { onSubmit: (event: FormEvent<HTMLFormElement>) => void; children: ReactNode }) {
  return (
    <form onSubmit={onSubmit} noValidate className="grid max-w-xl gap-5">
      {children}
    </form>
  );
}

export function LoginForm({ action, next }: { action: Action; next: string }) {
  const { state, pending, onSubmit } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next} />
      <TextField label="Email" name="email" type="email" autoComplete="email" required />
      <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
      <div className="flex flex-wrap items-center gap-4">
        <SubmitButton pending={pending}>Sign in</SubmitButton>
        <Link href="/forgot-password" className="text-sm font-semibold text-accent underline">
          Forgot your password?
        </Link>
      </div>
    </Form>
  );
}

export function EmailOnlyForm({ action, submitLabel }: { action: Action; submitLabel: string }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <TextField label="Email" name="email" type="email" autoComplete="email" error={errors.email} required />
      <div>
        <SubmitButton pending={pending}>{submitLabel}</SubmitButton>
      </div>
    </Form>
  );
}

// Local-development registration: email and password only.
export function RegisterForm({ action }: { action: Action }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <TextField label="Email" name="email" type="email" autoComplete="email" error={errors.email} required />
      <TextField label="Password" name="password" type="password" autoComplete="new-password" minLength={12} hint="At least 12 characters." error={errors.password} required />
      <TextField label="Confirm password" name="passwordConfirmation" type="password" autoComplete="new-password" error={errors.passwordConfirmation} required />
      <div>
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </div>
    </Form>
  );
}

export function PasswordForm({ action, requireCurrent }: { action: Action; requireCurrent: boolean }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      {requireCurrent && (
        <TextField label="Current password" name="currentPassword" type="password" autoComplete="current-password" error={errors.currentPassword} required />
      )}
      <TextField label="New password" name="password" type="password" autoComplete="new-password" minLength={12} hint="At least 12 characters." error={errors.password} required />
      <TextField label="Confirm new password" name="passwordConfirmation" type="password" autoComplete="new-password" error={errors.passwordConfirmation} required />
      <div>
        <SubmitButton pending={pending}>Change password</SubmitButton>
      </div>
    </Form>
  );
}

export function DeleteAccountForm({ action }: { action: Action }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <TextField label="Current password" name="password" type="password" autoComplete="current-password" error={errors.password} required />
      <TextField label="Type DELETE to confirm" name="confirmation" autoComplete="off" error={errors.confirmation} required />
      <div>
        <SubmitButton pending={pending} variant="danger">
          Delete my account
        </SubmitButton>
      </div>
    </Form>
  );
}
