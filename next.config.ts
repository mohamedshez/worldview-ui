import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["cesium", "resium"],
  env: {
    NEXT_PUBLIC_APP_VERSION: process.env.NEXT_PUBLIC_APP_VERSION ?? process.env.npm_package_version ?? "dev",
  },
};

export default nextConfig;
