import { createHash } from "node:crypto";
import { link, lstat, mkdir, stat } from "node:fs/promises";
import { join } from "node:path";

export async function sourceStamp(path: string): Promise<string> {
  const s = await stat(path, { bigint: true });
  return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
}

export function segmentKey(values: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(values)).digest("hex");
}

function expected(error: unknown, codes: string[]): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    codes.includes(String(error.code))
  );
}

export async function restoreSegment(
  cache: string,
  key: string,
  staging: string,
): Promise<boolean> {
  const path = join(cache, key + ".mov");
  try {
    const info = await lstat(path);
    if (!info.isFile() || info.size === 0) return false;
    await link(path, staging);
    return true;
  } catch (error) {
    if (expected(error, ["ENOENT", "EXDEV", "ENOTSUP"])) return false;
    throw error;
  }
}

export async function saveSegment(
  cache: string,
  key: string,
  staging: string,
): Promise<void> {
  await mkdir(cache, { recursive: true });
  try {
    // A hard link publishes the completed segment without copying partial data.
    await link(staging, join(cache, key + ".mov"));
  } catch (error) {
    if (!expected(error, ["EEXIST", "EXDEV", "ENOTSUP"])) throw error;
  }
}
