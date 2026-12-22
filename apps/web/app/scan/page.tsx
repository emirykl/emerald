import { ScanForm } from "@/components/ScanForm";
import { serverApi } from "@/lib/server";

export default async function ScanPage() {
  return <ScanForm info={await (await serverApi()).info()} />;
}
