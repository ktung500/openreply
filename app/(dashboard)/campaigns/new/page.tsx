import CampaignBuilder from "@/components/campaign-builder";

export default async function NewCampaignPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; instagramAccountId?: string }>;
}) {
  const { from, instagramAccountId } = await searchParams;
  return (
    <CampaignBuilder
      key={`${instagramAccountId}:${from}`}
      mode="new"
      sourceId={from}
      initialAccountId={instagramAccountId}
    />
  );
}
