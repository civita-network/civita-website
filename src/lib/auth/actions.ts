"use server";

import { redirect, unstable_rethrow } from "next/navigation";
import { websiteAuthenticationSuspended } from "@/lib/website-suspension";
import * as operations from "./operations.mjs";
import { requestDependencies } from "./server";

// Sign-out is the only Server Action; it reaches no rate-limited provider quota.
// Every other account operation is submitted to POST /api/account/<operation>.
export async function signOutAction(form: FormData) {
  if (websiteAuthenticationSuspended) redirect("/");

  try {
    await operations.signOut(await requestDependencies(), String(form.get("scope") ?? "local"));
  } catch (error) {
    unstable_rethrow(error);
    console.error("[civita-auth] sign-out failed", error instanceof Error ? error.name : "unknown");
  }
  redirect("/");
}
