export type ApplicationIcon =
  | "database"
  | "benchmark"
  | "experiment"
  | "simulation";

type ExternalUrl = `https://${string}` | `http://${string}`;

export type Application = {
  id: string;
  name: string;
  description: string;
  category: "Explore" | "Contribute" | "Analyze" | "Compare";
  icon: ApplicationIcon;
} & (
  | { status: "available"; externalUrl: ExternalUrl }
  | { status: "coming_soon"; externalUrl: ExternalUrl | null }
);

export function getApplicationUrl(application: Application): string | null {
  if (application.status !== "available") return null;

  const url = URL.parse(application.externalUrl);
  return url?.protocol === "https:" || url?.protocol === "http:"
    ? url.href
    : null;
}

export const applications: readonly Application[] = [
  {
    id: "experimental-data-submission",
    name: "Experimental Data Submission",
    description:
      "Contribute documented experimental datasets to CIVITA using standardized data structures and submission procedures.",
    category: "Contribute",
    externalUrl: null,
    status: "coming_soon",
    icon: "experiment",
  },
  {
    id: "computational-results-submission",
    name: "Computational Results Submission",
    description:
      "Submit computational results together with model definitions, parameter sets, simulation configurations, and provenance information.",
    category: "Contribute",
    externalUrl: null,
    status: "coming_soon",
    icon: "simulation",
  },
  {
    id: "experimental-database-search",
    name: "Experimental Database Search",
    description:
      "Discover and explore experimental concrete datasets, including material properties, specimen configurations, experimental procedures, and measured responses.",
    category: "Explore",
    externalUrl: null,
    status: "coming_soon",
    icon: "database",
  },
  {
    id: "computational-database-search",
    name: "Computational Database Search",
    description:
      "Search and retrieve computational simulation results, including model definitions, parameter sets, simulation configurations, predicted responses, and provenance information.",
    category: "Explore",
    externalUrl: null,
    status: "coming_soon",
    icon: "database",
  },
  {
    id: "parameter-identification-and-model-validation",
    name: "Parameter Identification and Model Validation",
    description:
      "Identify and calibrate computational model parameters using experimental data, and assess model predictions against independent experimental observations.",
    category: "Analyze",
    externalUrl: null,
    status: "coming_soon",
    icon: "simulation",
  },
  {
    id: "benchmarking",
    name: "Model Benchmarking",
    description:
      "Compare computational models and numerical implementations through standardized benchmark specifications and simulation results.",
    category: "Compare",
    externalUrl: null,
    status: "coming_soon",
    icon: "benchmark",
  },
];
