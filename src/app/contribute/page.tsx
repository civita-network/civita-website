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
      <p>Vetted CIVITA working group members submit one unchanged Geometry ZIP by pull request under <code>civita-geometry-contributions/submissions/</code> in the private contribution archive. GitHub Actions checks submissions, and a designated maintainer verifies and merges them for archival. Scientific review and approval, authoritative integration, and formal release follow separate workflows.</p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary">
        <a className="underline underline-offset-4" href="https://github.com/civita-network/civita-contributions/blob/main/civita-geometry-contributions/README.md">
          Geometry contribution guide
        </a>
        <a className="underline underline-offset-4" href="https://raw.githubusercontent.com/civita-network/civita-skills/95b88464367cb00383552df1454ba6ff7cb83ddf/skills/geometry-authoring/distribution/civita-geometry-authoring-v0.5.0.zip" download="civita-geometry-authoring-v0.5.0.zip">
          Download Geometry Authoring Skill
        </a>
      </div>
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
