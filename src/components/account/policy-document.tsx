import { Notice } from "./page-shell";

type PolicyText = {
  title: string;
  version: string;
  sections: readonly { heading: string; paragraphs: readonly string[] }[];
};

export function PolicyDocument({ document, inEffect }: { document: PolicyText; inEffect: boolean }) {
  return (
    <article className="grid max-w-[70ch] gap-6">
      <header className="grid gap-3">
        <h1 className="text-4xl font-semibold tracking-tight text-primary">{document.title}</h1>
        <p className="text-sm text-muted">Version {document.version}</p>
        {!inEffect && (
          <Notice tone="warning">This version has not been published and is not yet in effect.</Notice>
        )}
      </header>
      {document.sections.map((section) => (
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
