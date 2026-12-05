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
      <p>Geometry Library candidates are submitted through GitHub pull requests. Contributions require scientific review and maintainer approval.</p>
      <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary">
        <a className="underline underline-offset-4" href="https://github.com/civita-network/civita-schema/blob/2c609bc4bc853af8501a17649123315b44376be1/CONTRIBUTING.md">
          Geometry contribution guide
        </a>
        <a className="underline underline-offset-4" href="https://raw.githubusercontent.com/civita-network/civita-skills/2089b24d5a978a67af407ed29a5ac6ee650e1a51/skills/geometry-authoring/distribution/civita-geometry-authoring-v0.3.0.zip" download="civita-geometry-authoring-v0.3.0.zip">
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
