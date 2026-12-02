import type { ReactNode } from "react";
import { Notice } from "./page-shell";

export type PolicySection = { heading: string; paragraphs: ReactNode[] };

export function PolicyDocument({ title, version, sections }: { title: string; version: string; sections: PolicySection[] }) {
  return (
    <article className="grid max-w-[70ch] gap-6">
      <header className="grid gap-3">
        <h1 className="text-4xl font-semibold tracking-tight text-primary">{title}</h1>
        <p className="text-sm text-muted">Version {version}</p>
        <Notice tone="warning">
          Draft for legal review. This document is not yet in effect and is published only for testing of CIVITA accounts by designated testers.
        </Notice>
      </header>
      {sections.map((section) => (
        <section key={section.heading} className="grid gap-3">
          <h2 className="text-xl font-semibold text-primary">{section.heading}</h2>
          {section.paragraphs.map((paragraph, index) => (
            <p key={index} className="leading-relaxed text-slate">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </article>
  );
}
