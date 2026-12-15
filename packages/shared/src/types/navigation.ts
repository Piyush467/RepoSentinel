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
  | "settings"
  | "developer-setup";

export interface NavItemConfig {
  id: NavItemId;
  label: string;
  href: string;
  description: string;
}

export const APP_NAVIGATION_ITEMS: readonly NavItemConfig[] = [
  {
    id: "overview",
    label: "Home",
    href: "/",
    description: "Your repositories and what needs attention.",
  },
  {
    id: "dashboard",
    label: "Insights",
    href: "/dashboard",
    description: "Health, risk and activity across every repository.",
  },
  {
    id: "repositories",
    label: "Repositories",
    href: "/repositories",
    description: "Add code and follow its analysis.",
  },
  {
    id: "code-intelligence",
    label: "Code map",
    href: "/code-intelligence",
    description: "Symbols and how your files depend on each other.",
  },
  {
    id: "ai-assistant",
    label: "Ask your code",
    href: "/ai-assistant",
    description: "Search and question a repository, with file and line references.",
  },
  {
    id: "security",
    label: "Security",
    href: "/security",
    description: "Vulnerabilities, leaked secrets and risky dependencies.",
  },
  {
    id: "code-quality",
    label: "Quality",
    href: "/code-quality",
    description: "Complexity hotspots and code that is hard to maintain.",
  },
  {
    id: "code-review",
    label: "Review",
    href: "/code-review",
    description: "AI review findings and proposed patches.",
  },
  {
    id: "impact-analysis",
    label: "Change impact",
    href: "/impact-analysis",
    description: "See what a change could break.",
  },
  {
    id: "reports",
    label: "Reports",
    href: "/reports",
    description: "Export PDF and CSV summaries.",
  },
  {
    id: "settings",
    label: "Settings",
    href: "/settings",
    description: "Account, connections and service status.",
  },
  {
    id: "developer-setup",
    label: "Developer setup",
    href: "/developer-setup",
    description: "Server status and local services.",
  },
] as const;
