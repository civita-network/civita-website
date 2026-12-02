"use client";

import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import type { ActionResult } from "@/lib/auth/types";
import { CheckboxField, FormMessage, SelectField, SubmitButton, TextField } from "./fields";

// Name of an account operation handled by POST /api/account/<operation>.
type Action = string;
type Country = { code: string; name: string };
export type ProfileValues = {
  firstName: string;
  lastName: string;
  institution: string | null;
  independentResearcher: boolean;
  countryCode: string;
  orcid: string | null;
};
type Versions = { termsOfUse: string; privacyPolicy: string };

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

export function CodeForm({ action, next, label = "Verify" }: { action: Action; next: string; label?: string }) {
  const { state, pending, onSubmit } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next} />
      <TextField label="Authentication code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />
      <div>
        <SubmitButton pending={pending}>{label}</SubmitButton>
      </div>
    </Form>
  );
}

export function PasswordConfirmForm({ action, next }: { action: Action; next: string }) {
  const { state, pending, onSubmit } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <input type="hidden" name="next" value={next} />
      <TextField label="Password" name="password" type="password" autoComplete="current-password" required />
      <div>
        <SubmitButton pending={pending}>Confirm</SubmitButton>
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

function ProfileFields({ countries, values, errors }: { countries: Country[]; values?: ProfileValues; errors: Record<string, string> }) {
  const [independent, setIndependent] = useState(values?.independentResearcher ?? false);
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <TextField label="First name" name="firstName" autoComplete="given-name" defaultValue={values?.firstName} error={errors.firstName} required />
        <TextField label="Last name" name="lastName" autoComplete="family-name" defaultValue={values?.lastName} error={errors.lastName} required />
      </div>
      <CheckboxField name="independentResearcher" checked={independent} onChange={(event) => setIndependent(event.currentTarget.checked)}>
        I am an independent researcher without an institutional affiliation.
      </CheckboxField>
      {!independent && (
        <TextField
          label="Institution or organization"
          name="institution"
          autoComplete="organization"
          defaultValue={values?.institution ?? undefined}
          error={errors.institution}
          required
        />
      )}
      <SelectField
        label="Country"
        name="countryCode"
        defaultValue={values?.countryCode}
        error={errors.countryCode}
        options={countries.map((country) => ({ value: country.code, label: country.name }))}
        required
      />
      <TextField
        label="ORCID iD (optional)"
        name="orcid"
        defaultValue={values?.orcid ?? undefined}
        error={errors.orcid}
        hint="For example 0000-0002-1825-0097. ORCID verification is not yet available; the iD is self-reported."
      />
    </>
  );
}

function PolicyAcceptance({ versions, error }: { versions: Versions; error?: string }) {
  return (
    <>
      <input type="hidden" name="termsVersion" value={versions.termsOfUse} />
      <input type="hidden" name="privacyVersion" value={versions.privacyPolicy} />
      <div className="rounded-md border border-border bg-lavender p-4 text-sm leading-relaxed text-slate">
        <p className="font-semibold text-primary">Before you continue</p>
        <ul className="mt-2 list-disc space-y-1 ps-5">
          <li>Accepted scientific submissions become part of the permanent CIVITA repository.</li>
          <li>You cannot delete your own submissions after they are accepted.</li>
          <li>Deleting your login account leaves your past submissions, and the minimum provenance needed to attribute them, in CIVITA.</li>
        </ul>
      </div>
      <CheckboxField name="acceptPolicies" error={error}>
        I have read and accept the{" "}
        <Link href="/terms" target="_blank" className="font-semibold text-accent underline">
          Terms of Use
        </Link>{" "}
        (version {versions.termsOfUse}) and the{" "}
        <Link href="/privacy" target="_blank" className="font-semibold text-accent underline">
          Privacy Policy
        </Link>{" "}
        (version {versions.privacyPolicy}).
      </CheckboxField>
    </>
  );
}

export function RegisterForm({ action, countries, versions }: { action: Action; countries: Country[]; versions: Versions }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <ProfileFields countries={countries} errors={errors} />
      <TextField label="Email" name="email" type="email" autoComplete="email" error={errors.email} required />
      <TextField label="Password" name="password" type="password" autoComplete="new-password" minLength={12} hint="At least 12 characters." error={errors.password} required />
      <TextField label="Confirm password" name="passwordConfirmation" type="password" autoComplete="new-password" error={errors.passwordConfirmation} required />
      <PolicyAcceptance versions={versions} error={errors.acceptPolicies} />
      <div>
        <SubmitButton pending={pending}>Create account</SubmitButton>
      </div>
    </Form>
  );
}

export function CompleteProfileForm({ action, countries, versions }: { action: Action; countries: Country[]; versions: Versions }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <ProfileFields countries={countries} errors={errors} />
      <PolicyAcceptance versions={versions} error={errors.acceptPolicies} />
      <div>
        <SubmitButton pending={pending}>Complete profile</SubmitButton>
      </div>
    </Form>
  );
}

export function ProfileForm({ action, countries, values }: { action: Action; countries: Country[]; values: ProfileValues }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <ProfileFields countries={countries} values={values} errors={errors} />
      <div>
        <SubmitButton pending={pending}>Save profile</SubmitButton>
      </div>
    </Form>
  );
}

export function PolicyReacceptanceForm({ action, versions }: { action: Action; versions: Versions }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  if (state?.ok) return <FormMessage state={state} />;
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <PolicyAcceptance versions={versions} error={errors.acceptPolicies} />
      <div>
        <SubmitButton pending={pending}>Accept current policies</SubmitButton>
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

export function EmailChangeForm({ action }: { action: Action }) {
  const { state, pending, onSubmit, errors } = useAccountAction(action);
  return (
    <Form onSubmit={onSubmit}>
      <FormMessage state={state} />
      <TextField label="New email" name="newEmail" type="email" autoComplete="email" error={errors.newEmail} required />
      <TextField label="Current password" name="currentPassword" type="password" autoComplete="current-password" error={errors.currentPassword} required />
      <div>
        <SubmitButton pending={pending}>Change email</SubmitButton>
      </div>
    </Form>
  );
}

export function TotpEnrollment({ enroll, confirm }: { enroll: Action; confirm: Action }) {
  const enrollment = useAccountAction(enroll);
  const confirmation = useAccountAction(confirm);
  const started = enrollment.state?.ok ? enrollment.state : null;

  if (confirmation.state?.ok) return <FormMessage state={confirmation.state} />;
  if (!started) {
    return (
      <Form onSubmit={enrollment.onSubmit}>
        <FormMessage state={enrollment.state} />
        <div>
          <SubmitButton pending={enrollment.pending}>Set up an authenticator app</SubmitButton>
        </div>
      </Form>
    );
  }
  return (
    <div className="grid max-w-xl gap-5">
      <p className="text-sm leading-relaxed text-muted">
        Scan this code with an authenticator app, or enter the setup key, then enter the six-digit code it shows.
      </p>
      {/* Supabase returns the QR code as an SVG data URL generated on the server. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={started.qrCode} alt="Authenticator setup QR code" width={180} height={180} className="rounded-md border border-border bg-surface p-2" />
      <p className="text-sm text-slate">
        Setup key: <code className="break-all rounded bg-lavender px-1">{started.secret}</code>
      </p>
      <Form onSubmit={confirmation.onSubmit}>
        <FormMessage state={confirmation.state} />
        <input type="hidden" name="factorId" value={started.factorId} />
        <TextField label="Authentication code" name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required />
        <div>
          <SubmitButton pending={confirmation.pending}>Enable two-factor authentication</SubmitButton>
        </div>
      </Form>
    </div>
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
          Delete my login account
        </SubmitButton>
      </div>
    </Form>
  );
}
