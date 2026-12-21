// Saving downloaded artifacts (configs, OpenVPN zips, certificates).
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";

export function downloadsDir(): string {
  return process.env.SE_MANAGER_DOWNLOADS ?? join(homedir(), "Downloads");
}

/** Writes `data` to dir/name with mode 0600 and returns the path. Never overwrites: adds a suffix. */
export function saveBinary(dir: string, name: string, data: Uint8Array | string): string {
  mkdirSync(dir, { recursive: true });
  const safe = basename(name).replace(/[^A-Za-z0-9._-]/g, "_") || "download";
  let path = join(dir, safe);
  for (let i = 1; existsSync(path); i++) {
    const dot = safe.lastIndexOf(".");
    path = join(dir, dot > 0 ? `${safe.slice(0, dot)}-${i}${safe.slice(dot)}` : `${safe}-${i}`);
  }
  writeFileSync(path, data, { mode: 0o600 });
  chmodSync(path, 0o600);
  return path;
}
