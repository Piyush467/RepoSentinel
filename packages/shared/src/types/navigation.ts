export type NavItemId =
  | "overview"
  | "dashboard"
  | "repositories"
  | "code-intelligence"
  | "ai-assistant"
  | "security"
  | "code-quality"
  | "code-review"
  | "impact-analysis"
  | "reports"
  | "settings";

export interface NavItemConfig {
  id: NavItemId;
  label: string;
  href: string;
  description: string;
  phase: string;
}

export const APP_NAVIGATION_ITEMS: readonly NavItemConfig[] = [
  {
    id: "overview",
    label: "Overview",
    href: "/",
    description: "Platform foundation, runtime status, and workspace summary.",
    phase: "Phase 1",
  },
  {
    id: "dashboard",
    label: "Executive Dashboard",
    href: "/dashboard",
    description: "Global KPIs, repository health scores, security posture, and recent activity.",
    phase: "Phase 10",
  },
  {
    id: "repositories",
    label: "Repositories",
    href: "/repositories",
    description: "Connected Git repositories, sync state, and branch metadata.",
    phase: "Phase 2",
  },
  {
    id: "code-intelligence",
    label: "Code Intelligence",
    href: "/code-intelligence",
    description: "AST parsing, Tree-sitter symbols, and module dependency graphs.",
    phase: "Phase 3",
  },
  {
    id: "ai-assistant",
    label: "AI Assistant",
    href: "/ai-assistant",
    description: "Repository-aware RAG conversations with file and line citations.",
    phase: "Phase 4",
  },
  {
    id: "security",
    label: "Security",
    href: "/security",
    description: "Vulnerability detection, secret scanning, and risk posture.",
    phase: "Phase 5",
  },
  {
    id: "code-quality",
    label: "Code Quality",
    href: "/code-quality",
    description: "Maintainability metrics, complexity hotspots, and anti-patterns.",
    phase: "Phase 5",
  },
  {
    id: "code-review",
    label: "Code Review",
    href: "/code-review",
    description: "Automated pull request analysis and evidence-backed review notes.",
    phase: "Phase 6",
  },
  {
    id: "impact-analysis",
    label: "Impact Analysis",
    href: "/impact-analysis",
    description: "Cross-file blast radius and dependency change propagation.",
    phase: "Phase 6",
  },
  {
    id: "reports",
    label: "Reports",
    href: "/reports",
    description: "Exportable technical architecture and quality audit reports.",
    phase: "Phase 7",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    description: "Workspace preferences, AI provider routing, and runtime controls.",
    phase: "Phase 1",
  },
] as const;
