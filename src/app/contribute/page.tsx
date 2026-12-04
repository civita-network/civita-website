import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/section-heading";
import { policyBundle, policyHref, policySource } from "@/lib/policy-pages";

const description =
  "CIVITA will accept documented experimental datasets and simulation results with model, implementation, and provenance information.";

export const metadata: Metadata = { description };

export default function ContributePage() {
  const sourceRevision = policyBundle && !policyBundle.review ? policyBundle.revision : "main";

  return (
    <div className="space-y-5">
      <SectionHeading as="h1" title="Contribute" description={description} />
      <p>Geometry Library candidates are submitted through GitHub pull requests and require scientific review and maintainer approval. The revised submission instructions will be available after rollout.</p>
      <nav aria-label="Contribution policies" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary">
        <a className="underline underline-offset-4" href={policySource(sourceRevision, "CONTRIBUTING.md")}>
          Contribution Guidelines
        </a>
        {policyBundle && (
          <Link className="underline underline-offset-4" href={policyHref("licensing-policy")}>Licensing Policy</Link>
        )}
      </nav>
    </div>
  );
}
