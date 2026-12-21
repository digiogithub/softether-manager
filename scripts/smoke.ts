// Smoke test: starts the mock server, launches the app in SMOKE mode (under
// bun and, if built, the AOT binaries in dist/), expects SMOKE_OK.
//
//   bun scripts/smoke.ts            # mock only
//   SE_REAL_PORT=15555 SE_REAL_PASSWORD=... bun scripts/smoke.ts   # + real server
//
// SMOKE_E2E=1 additionally drives the UI (create hub + user, delete hub).
// Exits non-zero if any run fails.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { startMockServer } from "../mock/server.ts";

const root = join(import.meta.dir, "..");
const mock = startMockServer({ password: "mockpass" });

interface Target { name: string; env: Record<string, string> }
const targets: Target[] = [
  { name: "mock", env: { SE_HOST: "127.0.0.1", SE_PORT: String(mock.port), SE_PASSWORD: "mockpass", SE_HTTP: "1" } },
];
if (process.env.SE_REAL_PORT && process.env.SE_REAL_PASSWORD) {
  targets.push({
    name: "real",
    env: {
      SE_HOST: process.env.SE_REAL_HOST ?? "127.0.0.1", SE_PORT: process.env.SE_REAL_PORT,
      SE_PASSWORD: process.env.SE_REAL_PASSWORD, SE_INSECURE: "1",
    },
  });
}

const runners: { name: string; cmd: string[] }[] = [{ name: "bun", cmd: [process.execPath, join(root, "src/main.tsx")] }];
for (const bin of ["softether-manager", "softether-manager-trim"]) {
  const p = join(root, "dist", bin);
  if (existsSync(p)) runners.push({ name: bin, cmd: [p] });
}

let failed = 0;
for (const r of runners) {
  for (const t of targets) {
    const t0 = performance.now();
    const proc = Bun.spawn(r.cmd, { env: { ...process.env, ...t.env, SMOKE: "1" }, stdout: "pipe", stderr: "pipe" });
    const timer = setTimeout(() => proc.kill(), 30000);
    const out = await new Response(proc.stdout).text();
    const code = await proc.exited;
    clearTimeout(timer);
    const wall = Math.round(performance.now() - t0);
    const line = out.split("\n").find((l) => l.startsWith("SMOKE_OK "));
    const e2e = out.split("\n").find((l) => l.startsWith("E2E_OK "));
    const needE2E = process.env.SMOKE_E2E === "1";
    if (code === 0 && line && (!needE2E || e2e)) {
      console.log(`PASS ${r.name} vs ${t.name} (wall ${wall} ms): ${line.slice(9)}${e2e ? ` ${e2e}` : ""}`);
    } else {
      failed++;
      console.log(`FAIL ${r.name} vs ${t.name} exit=${code}\n${out}\n${await new Response(proc.stderr).text()}`);
    }
  }
}
mock.stop();
process.exit(failed ? 1 : 0);
