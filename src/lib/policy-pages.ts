import snapshot from "@/data/policies.generated.json";
import { policyDocuments, policyRepository } from "./policy-documents.mjs";

type Policy = (typeof policyDocuments)[number] & {
  title: string;
  effectiveDate: string | null;
  markdown: string;
};

export const policyBundle = snapshot as {
  revision: string;
  review: boolean;
  documents: Policy[];
} | null;

export function policyHref(slug: string) {
  return `/policies/${slug}`;
}

export function policySource(revision: string, file: string) {
  return `${policyRepository}/blob/${revision}/${file}`;
}
