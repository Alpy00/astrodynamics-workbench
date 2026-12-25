import { EarthLabPage } from "@/components/earth-lab-page";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/orbit-propagation");
export default function Page() { return <EarthLabPage kind="propagation"/>; }
