// Display helpers for API values (no UI deps).

export function bytes(n: number | undefined): string {
  const v = n ?? 0;
  if (v < 1024) return `${v} B`;
  const units = ["KB", "MB", "GB", "TB", "PB"];
  let x = v / 1024;
  let i = 0;
  while (x >= 1024 && i < units.length - 1) {
    x /= 1024;
    i++;
  }
  return `${x.toFixed(x < 10 ? 2 : 1)} ${units[i]}`;
}

/** SoftEther sends 1970-01-01 (or empty) for "never". */
export function dateTime(dt: string | undefined): string {
  if (!dt) return "-";
  const d = new Date(dt);
  if (Number.isNaN(d.getTime()) || d.getUTCFullYear() <= 1970) return "-"; // server uses 1970-01-01 for "never"
  const p = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export function duration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "-";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return d > 0 ? `${d}d ${h}h ${m}m` : h > 0 ? `${h}h ${m}m ${sec}s` : `${m}m ${sec}s`;
}

export function uptime(start: string, now: string): string {
  return duration(new Date(now).getTime() - new Date(start).getTime());
}

export const SERVER_TYPES: Record<number, string> = {
  0: "Standalone server",
  1: "Cluster controller",
  2: "Cluster member",
};

export const HUB_TYPES: Record<number, string> = { 0: "Standalone", 1: "Static", 2: "Dynamic" };

export const AUTH_TYPES: Record<number, string> = {
  0: "Anonymous",
  1: "Password",
  2: "User certificate",
  3: "Signed certificate",
  4: "RADIUS",
  5: "NT domain",
};

export const CONNECTION_TYPES: Record<number, string> = {
  0: "Client",
  1: "During initialization",
  2: "Login",
  3: "Additional",
  4: "Farm RPC",
  5: "Admin RPC",
  6: "Enum HUB",
  7: "Password change",
  8: "SSTP",
  9: "OpenVPN",
};

export function sessionKind(s: {
  LinkMode_bool: boolean; SecureNATMode_bool: boolean; BridgeMode_bool: boolean;
  Layer3Mode_bool: boolean; Client_BridgeMode_bool: boolean; Client_MonitorMode_bool: boolean;
}): string {
  if (s.LinkMode_bool) return "Cascade";
  if (s.SecureNATMode_bool) return "SecureNAT";
  if (s.BridgeMode_bool) return "Local bridge";
  if (s.Layer3Mode_bool) return "Layer 3";
  if (s.Client_BridgeMode_bool) return "Bridge client";
  if (s.Client_MonitorMode_bool) return "Monitor";
  return "Client";
}

/** Hub names: SoftEther allows up to 255 chars excluding a few specials. */
export function validHubName(name: string): boolean {
  return /^[A-Za-z0-9_\-.]{1,64}$/.test(name);
}

export function validUserName(name: string): boolean {
  return /^[A-Za-z0-9_\-.@]{1,255}$/.test(name);
}
