import { RepositoryAnalyticsDashboard } from "@/features/analytics/repository-analytics-dashboard";

export default async function RepositoryAnalyticsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RepositoryAnalyticsDashboard repositoryId={id} />;
}
