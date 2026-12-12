import * as React from "react";
import Link from "next/link";
import { Terminal } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

interface AuthCardShellProps {
  title: string;
  description: string;
  footerPrompt: string;
  footerLinkLabel: string;
  footerLinkHref: string;
  children: React.ReactNode;
}

export function AuthCardShell({
  title,
  description,
  footerPrompt,
  footerLinkLabel,
  footerLinkHref,
  children,
}: AuthCardShellProps) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background px-4 py-10">
      <div className="w-full max-w-md space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <Terminal className="h-5 w-5" />
          </div>
          <div className="mt-3 flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight text-foreground">
              RepoSentinel
            </span>
            <Badge variant="cyan">Part 2 · Auth</Badge>
          </div>
          <p className="mt-1 font-mono text-[11px] text-muted-foreground">
            Repository Intelligence & Software Quality Platform
          </p>
        </div>

        <Card className="border-border bg-card/90">
          <CardHeader className="space-y-1 pb-4">
            <CardTitle className="text-base font-semibold">{title}</CardTitle>
            <CardDescription>{description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {children}

            <div className="border-t border-border pt-4 text-center text-xs text-muted-foreground">
              {footerPrompt}{" "}
              <Link
                href={footerLinkHref}
                className="font-medium text-emerald-400 hover:text-emerald-300 underline-offset-4 hover:underline"
              >
                {footerLinkLabel}
              </Link>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
