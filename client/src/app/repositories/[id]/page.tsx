import { RepositoryDetail } from "@/features/repositories/repository-detail";

export default async function RepositoryDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RepositoryDetail repositoryId={id} />;
}
