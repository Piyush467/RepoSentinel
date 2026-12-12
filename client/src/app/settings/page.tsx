"use client";

import { ShieldCheck, User as UserIcon } from "lucide-react";
import { useAuth } from "@/components/providers/auth-provider";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ChangePasswordForm } from "@/features/auth/change-password-form";

export default function SettingsPage() {
  const { user } = useAuth();

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <UserIcon className="h-4 w-4 text-emerald-400" />
            <span>Authenticated Account</span>
          </CardTitle>
          <CardDescription>
            Session profile retrieved from GET /api/v1/auth/me using HTTP-only cookie credentials.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {user && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2.5">
                <div className="font-mono text-[11px] text-muted-foreground">Name</div>
                <div className="mt-0.5 text-sm font-medium text-foreground">{user.name}</div>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2.5">
                <div className="font-mono text-[11px] text-muted-foreground">Email</div>
                <div className="mt-0.5 font-mono text-xs text-foreground">{user.email}</div>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2.5">
                <div className="font-mono text-[11px] text-muted-foreground">Role</div>
                <div className="mt-1 flex items-center gap-2">
                  <Badge variant="cyan">
                    <ShieldCheck className="h-3 w-3" />
                    {user.role}
                  </Badge>
                </div>
              </div>
              <div className="rounded-md border border-border bg-[#070b12] px-3 py-2.5">
                <div className="font-mono text-[11px] text-muted-foreground">Last Login</div>
                <div className="mt-0.5 font-mono text-xs text-slate-300">
                  {user.lastLoginAt ?? "Current session"}
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <ChangePasswordForm />
    </div>
  );
}
