import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Explore | CIVITA",
  description: "Browse CIVITA scientific libraries, controlled vocabularies, and entity schemas.",
};

export default function ExplorePage() {
  return (
    <iframe
      className="explore-browser block h-[calc(100dvh-5rem)] min-h-[28rem] w-full border-0"
      src="/civita-browser/index.html"
      title="CIVITA scientific resources"
    />
  );
}
