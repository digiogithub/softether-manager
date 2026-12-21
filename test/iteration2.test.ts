// Unit tests (mock server) for protocols, certificates, RADIUS, SecureNAT,
// local bridge and clustering. All secrets here are obviously fake.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SERVER_CIPHERS, VpnRpcError, VpnServerRpc } from "../src/api/client.ts";
import { b64ToHex, certSummary, derToPem, serialHexToB64, toDerBase64 } from "../src/api/cert.ts";
import { saveBinary } from "../src/files.ts";
import { startMockServer, type MockServer } from "../mock/server.ts";

let mock: MockServer;
const rpc = () => new VpnServerRpc({ host: "127.0.0.1", port: mock.port, password: "pw", protocol: "http" });
beforeAll(() => {
  mock = startMockServer({ password: "pw" });
});
afterAll(() => mock.stop());

describe("IPsec / L2TP / EtherIP", () => {
  test("read, change, verify", async () => {
    const c = rpc();
    const before = await c.getIPsecServices();
    expect(before.L2TP_IPsec_bool).toBe(false);
    await c.setIPsecServices({ ...before, L2TP_IPsec_bool: true, L2TP_Raw_bool: true, IPsec_Secret_str: "fake-psk-2", L2TP_DefaultHub_str: "LAB" });
    const after = await c.getIPsecServices();
    expect(after).toMatchObject({ L2TP_IPsec_bool: true, L2TP_Raw_bool: true, EtherIP_IPsec_bool: false, IPsec_Secret_str: "fake-psk-2", L2TP_DefaultHub_str: "LAB" });
    expect(await c.setIPsecServices({ ...after, L2TP_DefaultHub_str: "NOPE" }).catch((e) => e)).toBeInstanceOf(VpnRpcError);
  });
  test("EtherIP / L2TPv3 client IDs", async () => {
    const c = rpc();
    await c.addEtherIpId({ Id_str: "router-1", HubName_str: "DEFAULT", UserName_str: "alice", Password_str: "fake" });
    expect((await c.enumEtherIpId()).map((e) => e.Id_str)).toEqual(["router-1"]);
    await c.deleteEtherIpId("router-1");
    expect(await c.enumEtherIpId()).toEqual([]);
  });
});

describe("OpenVPN / SSTP", () => {
  test("read, change, verify, config zip", async () => {
    const c = rpc();
    await c.setOpenVpnSstpConfig({ EnableOpenVPN_bool: true, OpenVPNPortList_str: "1194, 11940", EnableSSTP_bool: true });
    expect(await c.getOpenVpnSstpConfig()).toEqual({ EnableOpenVPN_bool: true, OpenVPNPortList_str: "1194, 11940", EnableSSTP_bool: true });
    const z = await c.makeOpenVpnConfigFile();
    expect(z.fileName).toEndWith(".zip");
    expect(Array.from(z.zip.slice(0, 2))).toEqual([0x50, 0x4b]); // "PK"
    const dir = mkdtempSync(join(tmpdir(), "se-zip-"));
    try {
      const path = saveBinary(dir, z.fileName, z.zip);
      expect(readFileSync(path).length).toBe(z.zip.length);
      expect((Bun.file(path).size)).toBe(z.zip.length);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("RADIUS and user auth types", () => {
  test("hub RADIUS settings", async () => {
    const c = rpc();
    await c.setHubRadius({ HubName_str: "DEFAULT", RadiusServerName_str: "radius.example.net", RadiusPort_u32: 1812, RadiusSecret_str: "fake-secret", RadiusRetryInterval_u32: 500 });
    expect(await c.getHubRadius("DEFAULT")).toMatchObject({ HubName_str: "DEFAULT", RadiusServerName_str: "radius.example.net", RadiusPort_u32: 1812 });
  });
  test("RADIUS / NT / signed-cert users keep their fields", async () => {
    const c = rpc();
    await c.createUser({ HubName_str: "DEFAULT", Name_str: "rad1", AuthType_u32: 4, RadiusUsername_utf: "rad1@corp" });
    expect((await c.getUser("DEFAULT", "rad1")).RadiusUsername_utf).toBe("rad1@corp");
    await c.createUser({ HubName_str: "DEFAULT", Name_str: "cert1", AuthType_u32: 3, CommonName_utf: "cert1.example", Serial_bin: serialHexToB64("01:ab") });
    const u = await c.getUser("DEFAULT", "cert1");
    expect(u.CommonName_utf).toBe("cert1.example");
    expect(b64ToHex(u.Serial_bin)).toBe("01:AB");
    await c.deleteUser("DEFAULT", "rad1");
    await c.deleteUser("DEFAULT", "cert1");
  });
});

describe("certificates", () => {
  test("server cert get / regenerate / set, PEM round trip", async () => {
    const c = rpc();
    const cert = await c.getServerCert();
    const s1 = certSummary(cert.Cert_bin);
    expect(s1?.subject).toContain("CN=mock-host");
    await c.regenerateServerCert("vpn.example.test");
    const cert2 = await c.getServerCert();
    expect(certSummary(cert2.Cert_bin)?.subject).toContain("CN=vpn.example.test");
    // import the old one back via PEM conversion
    await c.setServerCert({ Cert_bin: toDerBase64(derToPem(cert.Cert_bin)), Key_bin: toDerBase64(derToPem(cert.Key_bin, "PRIVATE KEY")) });
    expect((await c.getServerCert()).Cert_bin).toBe(cert.Cert_bin);
  });
  test("cipher", async () => {
    const c = rpc();
    await c.setServerCipher("ECDHE-RSA-AES256-GCM-SHA384");
    expect(await c.getServerCipher()).toBe("ECDHE-RSA-AES256-GCM-SHA384");
    expect(SERVER_CIPHERS).toContain("AES128-SHA");
  });
  test("trusted CA and CRL", async () => {
    const c = rpc();
    const { Cert_bin } = await c.getServerCert();
    await c.addCa("DEFAULT", Cert_bin);
    const list = await c.enumCa("DEFAULT");
    expect(list.length).toBe(1);
    expect((await c.getCa("DEFAULT", list[0]!.Key_u32)).Cert_bin).toBe(Cert_bin);
    await c.deleteCa("DEFAULT", list[0]!.Key_u32);
    expect(await c.enumCa("DEFAULT")).toEqual([]);
    expect(await c.addCa("DEFAULT", "bm90LWEtY2VydA==").catch((e) => e)).toBeInstanceOf(VpnRpcError);
    await c.addCrl({ HubName_str: "DEFAULT", CommonName_utf: "revoked.example", Serial_bin: serialHexToB64("0f") });
    const crl = await c.enumCrl("DEFAULT");
    expect(crl[0]?.CrlInfo_utf).toContain("revoked.example");
    await c.delCrl("DEFAULT", crl[0]!.Key_u32);
    expect(await c.enumCrl("DEFAULT")).toEqual([]);
  });
});

describe("SecureNAT", () => {
  test("enable, options, tables, disable", async () => {
    const c = rpc();
    await c.enableSecureNat("LAB");
    expect((await c.getHubStatus("LAB")).SecureNATEnabled_bool).toBe(true);
    const o = await c.getSecureNatOption("LAB");
    await c.setSecureNatOption({ ...o, Ip_ip: "10.9.0.1", DhcpLeaseIPStart_ip: "10.9.0.10", DhcpLeaseIPEnd_ip: "10.9.0.50", UseNat_bool: false });
    expect(await c.getSecureNatOption("LAB")).toMatchObject({ Ip_ip: "10.9.0.1", UseNat_bool: false, DhcpLeaseIPEnd_ip: "10.9.0.50" });
    expect((await c.enumNat("LAB")).length).toBe(1);
    expect((await c.enumDhcp("LAB"))[0]?.IpAddress_ip).toBe("192.168.30.10");
    await c.disableSecureNat("LAB");
    expect((await c.getHubStatus("LAB")).SecureNATEnabled_bool).toBe(false);
  });
});

describe("local bridge", () => {
  test("devices, add, delete", async () => {
    const c = rpc();
    expect((await c.getBridgeSupport()).IsBridgeSupportedOs_bool).toBe(true);
    expect((await c.enumEthernet()).map((e) => e.DeviceName_str)).toContain("eth0");
    await c.addLocalBridge("eth1", "DEFAULT", false);
    await c.addLocalBridge("soft1", "LAB", true);
    expect((await c.enumLocalBridge()).find((b) => b.DeviceName_str === "soft1")?.TapMode_bool).toBe(true);
    await c.deleteLocalBridge("eth1", "DEFAULT");
    await c.deleteLocalBridge("soft1", "LAB");
    expect(await c.enumLocalBridge()).toEqual([]);
  });
});

describe("clustering", () => {
  test("standalone -> controller -> member -> standalone", async () => {
    const c = rpc();
    expect((await c.getFarmSetting()).ServerType_u32).toBe(0);
    await c.setFarmSetting({ ServerType_u32: 1, NumPort_u32: 0, Ports_u32: [443], PublicIp_ip: "0.0.0.0", ControllerName_str: "", ControllerPort_u32: 0, MemberPasswordPlaintext_str: "", Weight_u32: 100, ControllerOnly_bool: false });
    const members = await c.enumFarmMember();
    expect(members[0]?.Controller_bool).toBe(true);
    expect((await c.getFarmInfo(members[0]!.Id_u32)).HubsList.length).toBeGreaterThan(0);
    await c.setFarmSetting({ ServerType_u32: 2, NumPort_u32: 0, Ports_u32: [443], PublicIp_ip: "0.0.0.0", ControllerName_str: "127.0.0.1", ControllerPort_u32: 443, MemberPasswordPlaintext_str: "fake", Weight_u32: 100, ControllerOnly_bool: false });
    expect((await c.getFarmConnectionStatus()).Online_bool).toBe(false);
    await c.setFarmSetting({ ServerType_u32: 0, NumPort_u32: 0, Ports_u32: [], PublicIp_ip: "0.0.0.0", ControllerName_str: "", ControllerPort_u32: 0, MemberPasswordPlaintext_str: "", Weight_u32: 100, ControllerOnly_bool: false });
    expect(await c.enumFarmMember().catch((e) => e)).toBeInstanceOf(VpnRpcError);
  });
});

describe("cert helpers", () => {
  test("PEM / DER / serial", () => {
    expect(serialHexToB64("")).toBe("");
    expect(b64ToHex(serialHexToB64("abc"))).toBe("0A:BC");
    expect(toDerBase64("-----BEGIN CERTIFICATE-----\nQUJD\n-----END CERTIFICATE-----\n")).toBe("QUJD");
    expect(toDerBase64(new Uint8Array([1, 2, 3]))).toBe("AQID");
    expect(certSummary("QUJD")).toBeNull();
  });
});
