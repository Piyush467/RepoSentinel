import type { NavItemId } from "@reposentinel/shared";
import {
  Activity,
  Bot,
  FileText,
  FolderGit2,
  GitPullRequest,
  Layers,
  LayoutDashboard,
  Network,
  Settings,
  ShieldAlert,
  Sparkles,
  SquareTerminal,
} from "lucide-react";

interface NavIconProps {
  id: NavItemId;
  className?: string;
}

export function NavIcon({ id, className }: NavIconProps) {
  switch (id) {
    case "overview":
      return <Activity className={className} />;
    case "dashboard":
      return <LayoutDashboard className={className} />;
    case "repositories":
      return <FolderGit2 className={className} />;
    case "code-intelligence":
      return <Network className={className} />;
    case "ai-assistant":
      return <Bot className={className} />;
    case "security":
      return <ShieldAlert className={className} />;
    case "code-quality":
      return <Sparkles className={className} />;
    case "code-review":
      return <GitPullRequest className={className} />;
    case "impact-analysis":
      return <Layers className={className} />;
    case "reports":
      return <FileText className={className} />;
    case "settings":
      return <Settings className={className} />;
    case "developer-setup":
      return <SquareTerminal className={className} />;
  }
}
