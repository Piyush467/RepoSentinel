import { APP_NAVIGATION_ITEMS, type NavItemId } from "@reposentinel/shared";
import { NavIcon } from "@/components/layout/nav-icons";
import { EmptyState } from "@/components/layout/state-views";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

interface ModulePlaceholderProps {
  navId: NavItemId;
}

export function ModulePlaceholder({ navId }: ModulePlaceholderProps) {
  const item = APP_NAVIGATION_ITEMS.find((entry) => entry.id === navId) ?? APP_NAVIGATION_ITEMS[0];

  if (!item) {
    return null;
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <EmptyState
        icon={<NavIcon id={item.id} className="h-5 w-5" />}
        badge={<Badge variant="cyan">{item.phase} · Placeholder</Badge>}
        title={`${item.label} module is not yet enabled`}
        description={`${item.description} This view is a Part 1 architectural placeholder and will be populated once the corresponding backend pipeline and APIs are implemented.`}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-xs font-mono uppercase tracking-wider text-muted-foreground">
            Implementation Scope Notes
          </CardTitle>
        </CardHeader>
        <CardContent className="text-xs leading-relaxed text-muted-foreground">
          Part 1 establishes the Next.js 16 App Router shell, shared TypeScript contracts in{" "}
          <code className="rounded bg-secondary px-1.5 py-0.5 font-mono text-slate-200">
            @reposentinel/shared
          </code>
          , Express 5 API foundation, Prisma schema, and Docker infrastructure. No simulated metrics
          or mocked analysis results are displayed here.
        </CardContent>
      </Card>
    </div>
  );
}
