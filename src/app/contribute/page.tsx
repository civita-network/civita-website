import type { Metadata } from "next";
import Link from "next/link";
import { SectionHeading } from "@/components/ui/section-heading";
import { policyBundle, policyHref, policySource } from "@/lib/policy-pages";

const description =
  "Find the currently supported CIVITA scientific contribution categories.";

export const metadata: Metadata = { description };

export default function ContributePage() {
  const sourceRevision = policyBundle && !policyBundle.review ? policyBundle.revision : "main";

  return (
    <div className="space-y-5">
      <SectionHeading as="h1" title="Contribute" description={description} />
      <p>Contributions are currently restricted to vetted CIVITA scientific working group members.</p>
      <section aria-labelledby="geometry-library-heading" className="space-y-3 rounded-xl border border-border p-5">
        <h2 id="geometry-library-heading" className="text-xl font-semibold">Geometry Library</h2>
        <p>Propose new generic geometry types using the CIVITA Geometry Authoring Skill and the Scientific Resource Submission Workflow.</p>
        <Link className="inline-block text-primary underline underline-offset-4" href="/explore#geometry-library">
          Open Geometry Library
        </Link>
      </section>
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
