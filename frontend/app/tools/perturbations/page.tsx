import { EarthLabPage } from "@/components/earth-lab-page";
import { moduleMetadata } from "@/lib/labs";

export const metadata = moduleMetadata("/tools/perturbations");
export default function Page() { return <EarthLabPage kind="perturbations"/>; }
