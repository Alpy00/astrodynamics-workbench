import type { NextConfig } from "next";

const nextConfig: NextConfig = process.env.WORKBENCH_DESKTOP === "1"
  ? {
      output: "export",
      trailingSlash: true,
      // Desktop FastAPI serves calculations directly. Only the .tsx UI routes are exported.
      pageExtensions: ["tsx"],
    }
  : { output: "standalone" };

export default nextConfig;
