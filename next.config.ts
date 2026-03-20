import { execSync } from 'node:child_process';
import type { NextConfig } from 'next';

function runGit(cmd: string): string | null {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return null;
  }
}

function normalizeTag(tag: string): string {
  return tag.replace(/^v/, '');
}

function bumpMinor(version: string): string | null {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return `${major}.${minor + 1}.0`;
}

function resolveAppVersion(): string {
  // Explicit override still wins when needed.
  if (process.env.NEXT_PUBLIC_APP_VERSION) {
    return process.env.NEXT_PUBLIC_APP_VERSION;
  }

  const sha = runGit('git rev-parse --short HEAD')
    ?? process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7)
    ?? 'local';

  const exactTag = runGit('git describe --tags --exact-match');
  if (exactTag) {
    return normalizeTag(exactTag);
  }

  const latestTag = runGit("git tag --list --sort=-v:refname 'v[0-9]*.[0-9]*.[0-9]*' '[0-9]*.[0-9]*.[0-9]*' | head -n 1");

  if (latestTag) {
    const normalizedLatest = normalizeTag(latestTag);
    const nextMinor = bumpMinor(normalizedLatest);
    const commitCount = Number(runGit(`git rev-list --count ${latestTag}..HEAD`) ?? '0');

    // Untagged deploys are treated as the next in-progress minor.
    if (nextMinor) {
      return `${nextMinor}-dev.${commitCount}+${sha}`;
    }
    return `${normalizedLatest}-dev.${commitCount}+${sha}`;
  }

  const pkgVersion = process.env.npm_package_version ?? '0.1.0';
  return `${pkgVersion}-dev+${sha}`;
}

const nextConfig: NextConfig = {
  transpilePackages: ['cesium', 'resium'],
  env: {
    NEXT_PUBLIC_APP_VERSION: resolveAppVersion(),
  },
};

export default nextConfig;
