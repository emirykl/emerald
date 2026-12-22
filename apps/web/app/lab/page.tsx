import type { Metadata } from "next";
import { ReplayPanel } from "@/components/ReplayPanel";
import { t } from "@/lib/messages";
import { serverApi } from "@/lib/server";

export const metadata: Metadata = { title: t.lab.title };

export default async function LabPage() {
  const api = await serverApi();
  const samples = (await api.listReports()).filter((item) => item.access === "sample");
  const envelopes = await Promise.all(samples.map((item) => api.getReport(item.reportId)));
  return <ReplayPanel samples={envelopes.map((envelope) => envelope.report)} />;
}
