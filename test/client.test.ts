import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { decodeConfig, VpnRpcError, VpnServerRpc, VpnTransportError } from "../src/api/client.ts";
import { bytes, dateTime, duration, sessionKind, validHubName } from "../src/api/format.ts";
import { loadProfiles, newProfile, saveProfiles } from "../src/profiles.ts";
import { startMockServer, type MockServer } from "../mock/server.ts";

let mock: MockServer;
let tlsMock: MockServer;
const rpc = () => new VpnServerRpc({ host: "127.0.0.1", port: mock.port, password: "pw", protocol: "http" });

beforeAll(() => {
  mock = startMockServer({ password: "pw" });
  tlsMock = startMockServer({ password: "pw", tls: true });
});
afterAll(() => {
  mock.stop();
  tlsMock.stop();
});

describe("transport", () => {
  test("Test RPC round-trips", async () => {
    expect((await rpc().test(42)).IntValue_u32).toBe(42);
  });

  test("wrong password -> auth error", async () => {
    const c = new VpnServerRpc({ host: "127.0.0.1", port: mock.port, password: "bad", protocol: "http" });
    const err = await c.getServerInfo().catch((e) => e);
    expect(err).toBeInstanceOf(VpnTransportError);
    expect((err as VpnTransportError).isAuthError).toBe(true);
  });

  test("self-signed TLS rejected unless insecure", async () => {
    const strict = new VpnServerRpc({ host: "127.0.0.1", port: tlsMock.port, password: "pw" });
    const err = await strict.test().catch((e) => e);
    expect(err).toBeInstanceOf(VpnTransportError);
    expect(String(err.message)).toContain("Accept self-signed");
    const lax = new VpnServerRpc({ host: "127.0.0.1", port: tlsMock.port, password: "pw", insecure: true });
    expect((await lax.test(7)).IntValue_u32).toBe(7);
  });

  test("JSON-RPC error -> VpnRpcError with code", async () => {
    const err = await rpc().getHubStatus("NOPE").catch((e) => e);
    expect(err).toBeInstanceOf(VpnRpcError);
    expect((err as VpnRpcError).code).toBe(8);
  });

  test("unreachable host -> transport error", async () => {
    const c = new VpnServerRpc({ host: "127.0.0.1", port: 1, password: "pw", protocol: "http", timeoutMs: 2000 });
    expect(await c.test().catch((e) => e)).toBeInstanceOf(VpnTransportError);
  });
});

describe("server admin", () => {
  test("info, status, listeners", async () => {
    const c = rpc();
    const info = await c.getServerInfo();
    expect(info.ServerVersionString_str).toContain("4.44");
    const st = await c.getServerStatus();
    expect(st.NumHubTotal_u32).toBeGreaterThan(0);
    const ls = await c.enumListener();
    expect(ls.map((l) => l.Ports_u32)).toContain(443);
  });

  test("listener create/enable/delete", async () => {
    const c = rpc();
    await c.createListener(8443, true);
    await c.enableListener(8443, false);
    expect((await c.enumListener()).find((l) => l.Ports_u32 === 8443)?.Enables_bool).toBe(false);
    await c.deleteListener(8443);
    expect((await c.enumListener()).some((l) => l.Ports_u32 === 8443)).toBe(false);
  });

  test("hub lifecycle", async () => {
    const c = rpc();
    await c.createHub({ HubName_str: "T1", Online_bool: true, AdminPasswordPlainText_str: "x" });
    expect((await c.enumHub()).find((h) => h.HubName_str === "T1")?.Online_bool).toBe(true);
    await c.setHubOnline("T1", false);
    expect((await c.getHubStatus("T1")).Online_bool).toBe(false);
    expect(await c.createHub({ HubName_str: "T1", Online_bool: true }).catch((e) => e)).toBeInstanceOf(VpnRpcError);
    await c.deleteHub("T1");
    expect((await c.enumHub()).some((h) => h.HubName_str === "T1")).toBe(false);
  });

  test("users and groups", async () => {
    const c = rpc();
    await c.createGroup({ HubName_str: "DEFAULT", Name_str: "ops" });
    await c.createUser({ HubName_str: "DEFAULT", Name_str: "carol", GroupName_str: "ops", AuthType_u32: 1, Auth_Password_str: "s3cret" });
    const u = (await c.enumUser("DEFAULT")).find((x) => x.Name_str === "carol");
    expect(u?.GroupName_str).toBe("ops");
    await c.setUser({ HubName_str: "DEFAULT", Name_str: "carol", GroupName_str: "ops", Realname_utf: "Carol", AuthType_u32: 1 });
    expect((await c.getUser("DEFAULT", "carol")).Realname_utf).toBe("Carol");
    // setUser without password wipes the hash (real-server behaviour); updateUser keeps it
    await c.setUser({ HubName_str: "DEFAULT", Name_str: "carol", GroupName_str: "ops", AuthType_u32: 1, Auth_Password_str: "pw2" });
    const h1 = (await c.getUser("DEFAULT", "carol")).HashedKey_bin;
    expect(h1).toBeTruthy();
    await c.updateUser({ HubName_str: "DEFAULT", Name_str: "carol", GroupName_str: "ops", Realname_utf: "C2", AuthType_u32: 1 });
    expect((await c.getUser("DEFAULT", "carol")).HashedKey_bin).toBe(h1);
    await c.setUser({ HubName_str: "DEFAULT", Name_str: "carol", GroupName_str: "ops", AuthType_u32: 1 });
    expect((await c.getUser("DEFAULT", "carol")).HashedKey_bin).toBe("");
    expect((await c.enumGroup("DEFAULT")).find((g) => g.Name_str === "ops")?.NumUsers_u32).toBe(1);
    await c.deleteUser("DEFAULT", "carol");
    await c.deleteGroup("DEFAULT", "ops");
    expect((await c.enumUser("DEFAULT")).some((x) => x.Name_str === "carol")).toBe(false);
  });

  test("sessions, links, access lists", async () => {
    const c = rpc();
    const s = await c.enumSession("DEFAULT");
    expect(s.length).toBeGreaterThan(0);
    await c.deleteSession("DEFAULT", s[0]!.Name_str);
    expect((await c.enumSession("DEFAULT")).length).toBe(s.length - 1);
    await c.setLinkOnline("DEFAULT", "to-office", false);
    expect((await c.enumLink("DEFAULT"))[0]?.Online_bool).toBe(false);
    expect((await c.enumAccess("DEFAULT")).length).toBe(1);
  });

  test("extras", async () => {
    const c = rpc();
    expect(decodeConfig(await c.getConfig())).toContain("declare root");
    expect((await c.enumConnection()).length).toBeGreaterThan(0);
    expect((await c.enumLogFile()).length).toBeGreaterThan(0);
    expect((await c.getAzureStatus()).IsEnabled_bool).toBe(false);
    expect(await c.getDDnsClientStatus().catch((e) => e)).toBeInstanceOf(VpnRpcError);
  });
});

describe("hub admin mode", () => {
  test("sees only its hub, cannot touch server", async () => {
    const c = new VpnServerRpc({ host: "127.0.0.1", port: mock.port, password: "labpw", hubName: "LAB", protocol: "http" });
    expect((await c.enumHub()).map((h) => h.HubName_str)).toEqual(["LAB"]);
    expect(((await c.enumListener().catch((e) => e)) as VpnRpcError).code).toBe(52);
    expect(((await c.enumUser("DEFAULT").catch((e) => e)) as VpnRpcError).code).toBe(52);
  });
});

describe("format", () => {
  test("helpers", () => {
    expect(bytes(512)).toBe("512 B");
    expect(bytes(1536)).toBe("1.50 KB");
    expect(dateTime("1970-01-01T00:00:00.000Z")).toBe("-");
    expect(duration(90_061_000)).toBe("1d 1h 1m");
    expect(validHubName("DEFAULT")).toBe(true);
    expect(validHubName("bad name")).toBe(false);
    expect(sessionKind({ LinkMode_bool: true, SecureNATMode_bool: false, BridgeMode_bool: false, Layer3Mode_bool: false, Client_BridgeMode_bool: false, Client_MonitorMode_bool: false })).toBe("Cascade");
  });
});

describe("profiles", () => {
  test("saved with 0600, password dropped when not saved", () => {
    const dir = mkdtempSync(join(tmpdir(), "se-prof-"));
    try {
      const path = join(dir, "sub", "profiles.json");
      const a = { ...newProfile(), name: "a", password: "keep" };
      const b = { ...newProfile(), name: "b", password: "drop", savePassword: false };
      saveProfiles([a, b], path);
      expect(statSync(path).mode & 0o777).toBe(0o600);
      const back = loadProfiles(path);
      expect(back.map((p) => p.password)).toEqual(["keep", ""]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
