// Saved connection profiles, like the connection list of the Windows
// "SoftEther VPN Server Manager". Stored as JSON with 0600 permissions in
// $XDG_CONFIG_HOME/softether-manager/profiles.json. Passwords are stored in
// that file unless the profile uses the desktop keyring (secret-tool).

import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { ConnectionParams } from "./api/client.ts";

export interface Profile {
  id: string;
  name: string;
  host: string;
  port: number;
  /** Empty = server admin mode; otherwise Virtual Hub admin mode for this hub. */
  hubName: string;
  /** Plain password; empty when keyring is used or the password is not saved. */
  password: string;
  savePassword: boolean;
  useKeyring: boolean;
  insecure: boolean;
  protocol?: "https" | "http";
}

export function configDir(): string {
  const base = process.env.SE_MANAGER_CONFIG_DIR
    ?? join(process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"), "softether-manager");
  return base;
}

export function profilesPath(): string {
  return join(configDir(), "profiles.json");
}

export function newProfile(): Profile {
  return {
    id: crypto.randomUUID(),
    name: "New connection",
    host: "localhost",
    port: 443,
    hubName: "",
    password: "",
    savePassword: true,
    useKeyring: false,
    insecure: true,
    protocol: "https",
  };
}

export function loadProfiles(path = profilesPath()): Profile[] {
  if (!existsSync(path)) return [];
  try {
    const raw = JSON.parse(readFileSync(path, "utf8"));
    if (!Array.isArray(raw)) return [];
    return raw.map((p) => ({ ...newProfile(), ...p }));
  } catch {
    return [];
  }
}

export function saveProfiles(list: Profile[], path = profilesPath()): void {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const clean = list.map((p) => ({ ...p, password: p.savePassword && !p.useKeyring ? p.password : "" }));
  const tmp = `${path}.tmp`;
  writeFileSync(tmp, JSON.stringify(clean, null, 2), { mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, path);
}

export function toConnection(p: Profile, password: string): ConnectionParams {
  return {
    host: p.host,
    port: p.port,
    password,
    hubName: p.hubName || undefined,
    insecure: p.insecure,
    protocol: p.protocol ?? "https",
  };
}

// ---- Optional keyring via libsecret's secret-tool

export function keyringAvailable(): boolean {
  return Bun.which("secret-tool") !== null;
}

export async function keyringStore(id: string, password: string): Promise<boolean> {
  const p = Bun.spawn(["secret-tool", "store", "--label=SoftEther Manager", "service", "softether-manager", "profile", id], {
    stdin: new Blob([password]),
    stdout: "ignore",
    stderr: "ignore",
  });
  return (await p.exited) === 0;
}

export async function keyringLookup(id: string): Promise<string | null> {
  const p = Bun.spawn(["secret-tool", "lookup", "service", "softether-manager", "profile", id], {
    stdout: "pipe",
    stderr: "ignore",
  });
  const out = await new Response(p.stdout).text();
  return (await p.exited) === 0 ? out : null;
}

export async function keyringClear(id: string): Promise<void> {
  const p = Bun.spawn(["secret-tool", "clear", "service", "softether-manager", "profile", id], {
    stdout: "ignore",
    stderr: "ignore",
  });
  await p.exited;
}
