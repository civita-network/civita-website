"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import * as operations from "./operations.mjs";
import { requestDependencies, type RequestDependencies } from "./server";

export type ActionResult = {
  ok: boolean;
  message?: string;
  errors?: Record<string, string>;
  redirect?: string;
  factorId?: string;
  qrCode?: string;
  secret?: string;
};

type Operation = (deps: RequestDependencies, form: FormData) => Promise<ActionResult>;

async function run(operation: Operation, form: FormData): Promise<ActionResult> {
  let result: ActionResult;
  try {
    result = await operation(await requestDependencies(), form);
  } catch (error) {
    unstable_rethrow(error);
    console.error("[civita-auth] action failed", error instanceof Error ? error.name : "unknown");
    result = { ok: false, message: "Account services are temporarily unavailable. Try again later." };
  }
  if (result.ok && result.redirect) redirect(result.redirect);
  return result;
}

// Each action takes the previous state first, for React's useActionState.
export async function signInAction(_: ActionResult | null, form: FormData) {
  return run(operations.signIn, form);
}
export async function verifyMfaAction(_: ActionResult | null, form: FormData) {
  return run(operations.verifyMfa, form);
}
export async function reauthenticateAction(_: ActionResult | null, form: FormData) {
  return run(operations.reauthenticate, form);
}
export async function registerAction(_: ActionResult | null, form: FormData) {
  return run(operations.registerResearcher, form);
}
export async function completeRegistrationAction(_: ActionResult | null, form: FormData) {
  return run(async (deps, data) => {
    const result = await operations.completeRegistration(deps, data);
    return result.ok ? { ...result, redirect: "/account" } : result;
  }, form);
}
export async function requestPasswordResetAction(_: ActionResult | null, form: FormData) {
  return run(operations.requestPasswordReset, form);
}
export async function changePasswordAction(_: ActionResult | null, form: FormData) {
  return run(operations.changePassword, form);
}
export async function changeEmailAction(_: ActionResult | null, form: FormData) {
  return run(operations.changeEmail, form);
}
export async function updateProfileAction(_: ActionResult | null, form: FormData) {
  return run(operations.updateProfile, form);
}
export async function acceptPoliciesAction(_: ActionResult | null, form: FormData) {
  return run(operations.acceptCurrentPolicies, form);
}
export async function resendVerificationAction(_: ActionResult | null, form: FormData) {
  return run(operations.resendVerification, form);
}
export async function enrollTotpAction(_: ActionResult | null, form: FormData) {
  return run((deps) => operations.enrollTotp(deps), form);
}
export async function confirmTotpAction(_: ActionResult | null, form: FormData) {
  return run(operations.confirmTotp, form);
}
export async function deleteAccountAction(_: ActionResult | null, form: FormData) {
  return run(operations.deleteOwnAccount, form);
}
export async function signOutAction(form: FormData) {
  await run((deps, data) => operations.signOut(deps, String(data.get("scope") ?? "local")), form);
}
