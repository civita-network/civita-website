import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Markdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { policyRepository } from "@/lib/policy-documents.mjs";
import { policyBundle, policyHref, policySource } from "@/lib/policy-pages";

type Props = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return policyBundle?.documents.map(({ slug }) => ({ slug })) ?? [];
}

async function findPolicy(params: Props["params"]) {
  const { slug } = await params;
  const policy = policyBundle?.documents.find((document) => document.slug === slug);
  if (!policyBundle || !policy) notFound();
  return { policy, ...policyBundle };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { policy, review } = await findPolicy(params);
  return {
    title: policy.title,
    ...(review && { robots: { index: false, follow: false } }),
  };
}

const dateFormat = new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" });

export default async function PolicyPage({ params }: Props) {
  const { policy, revision, review, documents } = await findPolicy(params);
  const sourceRevision = review ? "main" : revision;
  const source = policySource(sourceRevision, policy.file);
  const history = `${policyRepository}/commits/main/${policy.file}`;

  function policyLink(url: string) {
    const safeUrl = defaultUrlTransform(url);
    if (!safeUrl || /^[a-z][a-z\d+.-]*:/i.test(safeUrl) || /^(\/\/|#)/.test(safeUrl)) return safeUrl;
    const resolved = new URL(safeUrl, source);
    const destination = documents.find(({ file }) => resolved.href === policySource(sourceRevision, file));
    return destination ? policyHref(destination.slug) : resolved.href;
  }

  return (
    <article className="max-w-3xl">
      <header className="mb-8 border-b border-border pb-6">
        <h1 className="text-4xl font-semibold tracking-tight text-primary sm:text-5xl">{policy.title}</h1>
        {review && <p className="mt-4 font-semibold text-primary">Local policy review</p>}
        {policy.effectiveDate && (
          <p className="mt-4 text-sm text-muted">
            Effective <time dateTime={policy.effectiveDate}>{dateFormat.format(new Date(policy.effectiveDate))}</time>
          </p>
        )}
        <ul className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm text-primary">
          <li><a className="underline underline-offset-4" href={source}>View document on GitHub</a></li>
          <li><a className="underline underline-offset-4" href={history}>GitHub revision history</a></li>
        </ul>
        <p className="mt-3 text-sm break-all text-muted">
          {review ? "Local source revision" : "Source revision"} <code>{revision}</code>
        </p>
      </header>
      <div className="policy-copy">
        <Markdown
          remarkPlugins={[remarkGfm]}
          skipHtml
          urlTransform={policyLink}
          components={{
            table: ({ children }) => (
              <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Policy table">
                <table>{children}</table>
              </div>
            ),
          }}
        >
          {policy.markdown}
        </Markdown>
      </div>
    </article>
  );
}
