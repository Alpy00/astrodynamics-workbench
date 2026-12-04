import type { Metadata } from "next";
import { EarthLabPage } from "@/components/earth-lab-page";
export const metadata: Metadata = { title: "Ground Tracks & Visibility" };
export default function Page() { return <EarthLabPage kind="ground-tracks"/>; }
