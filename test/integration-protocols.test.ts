// Integration tests that ENABLE network protocols (IPsec/L2TP, OpenVPN/SSTP),
// SecureNAT and cluster settings on a REAL SoftEther server.
//
// SAFETY: run only with the server AND this test inside an isolated network
// namespace (`unshare -rn`, loopback only). Requires SE_REAL_ALLOW_PROTOCOLS=1
// in addition to SE_REAL_PORT / SE_REAL_PASSWORD. Every setting is restored.
import { describe, expect, test } from "bun:test";
import { VpnRpcError, VpnServerRpc } from "../src/api/client.ts";
import { certSummary } from "../src/api/cert.ts";

const port = Number(process.env.SE_REAL_PORT ?? 0);
const password = process.env.SE_REAL_PASSWORD ?? "";
const enabled = port > 0 && password !== "" && process.env.SE_REAL_ALLOW_PROTOCOLS === "1";

describe.skipIf(!enabled)("real vpnserver protocols (netns only)", () => {
  const rpc = new VpnServerRpc({ host: "127.0.0.1", port, password, insecure: true, timeoutMs: 30000 });

  test("IPsec / L2TP / EtherIP: change and restore", async () => {
    const orig = await rpc.getIPsecServices();
    try {
      await rpc.setIPsecServices({ L2TP_IPsec_bool: true, L2TP_Raw_bool: true, EtherIP_IPsec_bool: true, IPsec_Secret_str: "fakepsk1", L2TP_DefaultHub_str: "TESTHUB" });
      expect(await rpc.getIPsecServices()).toEqual({ L2TP_IPsec_bool: true, L2TP_Raw_bool: true, EtherIP_IPsec_bool: true, IPsec_Secret_str: "fakepsk1", L2TP_DefaultHub_str: "TESTHUB" });
      await rpc.addEtherIpId({ Id_str: "zz-it-router", HubName_str: "DEFAULT", UserName_str: "nobody", Password_str: "fake" });
      expect((await rpc.enumEtherIpId()).some((e) => e.Id_str === "zz-it-router")).toBe(true);
      await rpc.deleteEtherIpId("zz-it-router");
    } finally {
      await rpc.setIPsecServices(orig);
    }
    expect((await rpc.getIPsecServices()).L2TP_IPsec_bool).toBe(orig.L2TP_IPsec_bool);
  });

  test("OpenVPN / SSTP: change, config zip, restore", async () => {
    const orig = await rpc.getOpenVpnSstpConfig();
    try {
      await rpc.setOpenVpnSstpConfig({ EnableOpenVPN_bool: true, OpenVPNPortList_str: "1194, 11940", EnableSSTP_bool: true });
      const now = await rpc.getOpenVpnSstpConfig();
      expect(now.EnableOpenVPN_bool && now.EnableSSTP_bool).toBe(true);
      expect(now.OpenVPNPortList_str.replace(/\s/g, "")).toBe("1194,11940");
      const z = await rpc.makeOpenVpnConfigFile();
      expect(Array.from(z.zip.slice(0, 2))).toEqual([0x50, 0x4b]);
      expect(z.zip.length).toBeGreaterThan(1000);
    } finally {
      await rpc.setOpenVpnSstpConfig(orig);
    }
    expect((await rpc.getOpenVpnSstpConfig()).EnableOpenVPN_bool).toBe(false);
  });

  test("RADIUS + CA + CRL + user auth types on a temp hub", async () => {
    const hub = `ZZ_IT_${Math.random().toString(36).slice(2, 7)}`;
    await rpc.createHub({ HubName_str: hub, Online_bool: true });
    try {
      await rpc.setHubRadius({ HubName_str: hub, RadiusServerName_str: "127.0.0.1", RadiusPort_u32: 1812, RadiusSecret_str: "fake-secret", RadiusRetryInterval_u32: 500 });
      expect((await rpc.getHubRadius(hub)).RadiusServerName_str).toBe("127.0.0.1");
      const cert = await rpc.getServerCert();
      await rpc.addCa(hub, cert.Cert_bin);
      const ca = await rpc.enumCa(hub);
      expect(ca.length).toBe(1);
      await rpc.deleteCa(hub, ca[0]!.Key_u32);
      await rpc.addCrl({ HubName_str: hub, CommonName_utf: "revoked.example" });
      const crl = await rpc.enumCrl(hub);
      expect(crl.length).toBe(1);
      await rpc.delCrl(hub, crl[0]!.Key_u32);
      await rpc.createUser({ HubName_str: hub, Name_str: "rad", AuthType_u32: 4, RadiusUsername_utf: "rad@corp" });
      expect((await rpc.getUser(hub, "rad")).RadiusUsername_utf).toBe("rad@corp");
      await rpc.createUser({ HubName_str: hub, Name_str: "fixed", AuthType_u32: 2, UserX_bin: cert.Cert_bin });
      expect(certSummary((await rpc.getUser(hub, "fixed")).UserX_bin ?? "")).not.toBeNull();
      await rpc.createUser({ HubName_str: hub, Name_str: "signed", AuthType_u32: 3, CommonName_utf: "signed.example" });
      expect((await rpc.getUser(hub, "signed")).CommonName_utf).toBe("signed.example");
      // SecureNAT
      await rpc.enableSecureNat(hub);
      const o = await rpc.getSecureNatOption(hub);
      await rpc.setSecureNatOption({ ...o, Ip_ip: "10.77.0.1", DhcpLeaseIPStart_ip: "10.77.0.10", DhcpLeaseIPEnd_ip: "10.77.0.20", DhcpGatewayAddress_ip: "10.77.0.1", DhcpDnsServerAddress_ip: "10.77.0.1" });
      expect((await rpc.getSecureNatOption(hub)).Ip_ip).toBe("10.77.0.1");
      expect((await rpc.getHubStatus(hub)).SecureNATEnabled_bool).toBe(true);
      expect(await rpc.enumNat(hub)).toBeArray();
      expect(await rpc.enumDhcp(hub)).toBeArray();
      await rpc.disableSecureNat(hub);
    } finally {
      await rpc.deleteHub(hub);
    }
  });

  test("cipher change and restore", async () => {
    const orig = await rpc.getServerCipher();
    await rpc.setServerCipher("AES256-SHA");
    expect(await rpc.getServerCipher()).toBe("AES256-SHA");
    await rpc.setServerCipher(orig);
  });

  test("bridge support and clustering reads", async () => {
    expect((await rpc.getBridgeSupport()).IsBridgeSupportedOs_bool).toBe(true);
    expect(await rpc.enumEthernet()).toBeArray();
    expect((await rpc.getFarmSetting()).ServerType_u32).toBe(0);
    expect(((await rpc.enumFarmMember().catch((e) => e)) as VpnRpcError).code).toBe(46);
    expect(((await rpc.getFarmConnectionStatus().catch((e) => e)) as VpnRpcError).code).toBe(55);
  });
});
