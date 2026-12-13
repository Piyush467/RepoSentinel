import { RepositoryAssistantWorkspace } from "@/features/assistant/repository-assistant-workspace";

export default async function RepositoryAssistantPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <RepositoryAssistantWorkspace repositoryId={id} />;
}
