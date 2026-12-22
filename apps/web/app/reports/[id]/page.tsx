import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReportView } from "@/components/ReportView";
import { t } from "@/lib/messages";
import { orNull, serverApi } from "@/lib/server";

type Props = { params: Promise<{ id: string }> };

export const metadata: Metadata = { title: t.reports.title, robots: { index: false } };

export default async function ReportPage({ params }: Props) {
  const { id } = await params;
  const api = await serverApi();
  const [envelope, info] = await Promise.all([orNull(api.getReport(id)), api.info()]);
  if (!envelope) notFound();
  return <ReportView key={envelope.report.reportId} envelope={envelope} registryId={info.registryId} />;
}
