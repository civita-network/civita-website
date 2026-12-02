import type { ReactNode } from "react";
import { SectionHeading } from "@/components/ui/section-heading";

export function AccountPageShell({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <div className="grid gap-8">
      <SectionHeading as="h1" title={title} description={description} />
      {children}
    </div>
  );
}

export function Notice({ children, tone = "info" }: { children: ReactNode; tone?: "info" | "warning" }) {
  const colors = tone === "warning" ? "border-amber-300 bg-amber-50 text-amber-900" : "border-border bg-lavender text-primary";
  return <div className={`max-w-3xl rounded-md border px-4 py-3 text-sm leading-relaxed ${colors}`}>{children}</div>;
}
