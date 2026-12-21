// Integration tests against a REAL SoftEther VPN Server. Skipped unless
// SE_REAL_PORT and SE_REAL_PASSWORD are set (SE_REAL_HOST default 127.0.0.1).
// Creates and deletes a temporary hub named ZZ_IT_<random>.
import { describe, expect, test } from "bun:test";
import { decodeConfig, VpnRpcError, VpnServerRpc, VpnTransportError } from "../src/api/client.ts";

const port = Number(process.env.SE_REAL_PORT ?? 0);
const password = process.env.SE_REAL_PASSWORD ?? "";
const host = process.env.SE_REAL_HOST ?? "127.0.0.1";
const enabled = port > 0 && password !== "";

describe.skipIf(!enabled)("real vpnserver", () => {
  const rpc = new VpnServerRpc({ host, port, password, insecure: true });
  const hub = `ZZ_IT_${Math.random().toString(36).slice(2, 8)}`;

  test("info/status/listeners/config", async () => {
    expect((await rpc.test(5)).IntValue_u32).toBe(5);
    expect((await rpc.getServerInfo()).ServerBuildInt_u32).toBeGreaterThan(9000);
    expect((await rpc.getServerStatus()).NumHubTotal_u32).toBeGreaterThan(0);
    expect((await rpc.enumListener()).some((l) => l.Ports_u32 === port)).toBe(true);
    expect(decodeConfig(await rpc.getConfig())).toContain("declare root");
  });

  test("strict TLS rejects the default self-signed cert", async () => {
    const strict = new VpnServerRpc({ host, port, password });
    expect(await strict.test().catch((e) => e)).toBeInstanceOf(VpnTransportError);
  });

  test("wrong password is an auth error", async () => {
    const bad = new VpnServerRpc({ host, port, password: password + "x", insecure: true });
    const e = await bad.test().catch((x) => x);
    expect((e as VpnTransportError).isAuthError).toBe(true);
  });

  test("hub, group, user lifecycle (password preserved on edit)", async () => {
    await rpc.createHub({ HubName_str: hub, Online_bool: true, AdminPasswordPlainText_str: "hubpw-" + hub });
    try {
      await rpc.setHubOnline(hub, false);
      expect((await rpc.getHubStatus(hub)).Online_bool).toBe(false);
      await rpc.setHubOnline(hub, true);
      await rpc.createGroup({ HubName_str: hub, Name_str: "g1" });
      await rpc.createUser({ HubName_str: hub, Name_str: "u1", GroupName_str: "g1", AuthType_u32: 1, Auth_Password_str: "p1" });
      const before = (await rpc.getUser(hub, "u1")).HashedKey_bin;
      await rpc.updateUser({ HubName_str: hub, Name_str: "u1", GroupName_str: "g1", Realname_utf: "U One", AuthType_u32: 1 });
      const after = await rpc.getUser(hub, "u1");
      expect(after.Realname_utf).toBe("U One");
      expect(after.HashedKey_bin).toBe(before);
      expect((await rpc.enumGroup(hub))[0]?.NumUsers_u32).toBe(1);
      expect(await rpc.enumSession(hub)).toBeArray();
      expect(await rpc.enumLink(hub)).toBeArray();
      expect(await rpc.enumAccess(hub)).toBeArray();
      // hub admin mode
      const ha = new VpnServerRpc({ host, port, password: "hubpw-" + hub, hubName: hub, insecure: true });
      expect((await ha.enumUser(hub)).map((u) => u.Name_str)).toEqual(["u1"]);
      // Real server lets hub admins read EnumListener; other hubs and writes are denied.
      expect(await ha.enumUser("DEFAULT").catch((e) => e)).toBeInstanceOf(VpnRpcError);
      expect(await ha.createListener(15999).catch((e) => e)).toBeInstanceOf(VpnRpcError);
      await rpc.deleteUser(hub, "u1");
      await rpc.deleteGroup(hub, "g1");
    } finally {
      await rpc.deleteHub(hub);
    }
    expect((await rpc.enumHub()).some((h) => h.HubName_str === hub)).toBe(false);
  });
});
