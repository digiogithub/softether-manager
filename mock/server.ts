// Mock SoftEther VPN Server JSON-RPC endpoint for tests and offline UI work.
// Responses are shaped like the real API (vpnserver_api_doc.html) and like
// what a real SoftEther 4.44 server returned during development.
//
// Usage: bun mock/server.ts [--port 15556] [--password secret] [--tls]

import { X509Certificate } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const now = () => new Date().toISOString();
const NEVER = "1970-01-01T09:00:00.000Z";

interface MockUser {
  Name_str: string; GroupName_str: string; Realname_utf: string; Note_utf: string;
  AuthType_u32: number; Auth_Password_str?: string; hash?: string; auth?: Record<string, unknown>; NumLogin_u32: number; CreatedTime_dt: string;
}
interface MockHub {
  HubName_str: string; Online_bool: boolean; HubType_u32: number; CreatedTime_dt: string;
  AdminPassword: string;
  users: MockUser[];
  groups: { Name_str: string; Realname_utf: string; Note_utf: string }[];
  sessions: { Name_str: string; Username_str: string; ClientIP_ip: string; Hostname_str: string; LinkMode_bool: boolean; SecureNATMode_bool: boolean }[];
  links: { AccountName_utf: string; Online_bool: boolean; Connected_bool: boolean; Hostname_str: string; TargetHubName_str: string }[];
  access: { Id_u32: number; Note_utf: string; Active_bool: boolean; Priority_u32: number; Discard_bool: boolean; Protocol_u32: number; SrcIpAddress_ip: string; DestIpAddress_ip: string }[];
}

export interface MockState {
  listeners: { Ports_u32: number; Enables_bool: boolean; Errors_bool: boolean }[];
  hubs: MockHub[];
  startTime: string;
  calls: string[];
  ipsec: { L2TP_Raw_bool: boolean; L2TP_IPsec_bool: boolean; EtherIP_IPsec_bool: boolean; IPsec_Secret_str: string; L2TP_DefaultHub_str: string };
  etherIp: { Id_str: string; HubName_str: string; UserName_str: string; Password_str: string }[];
  ovpn: { EnableOpenVPN_bool: boolean; OpenVPNPortList_str: string; EnableSSTP_bool: boolean };
  cert: { Cert_bin: string; Key_bin: string } | null;
  cipher: string;
  bridges: { DeviceName_str: string; HubNameLB_str: string; Online_bool: boolean; Active_bool: boolean; TapMode_bool: boolean }[];
  farm: { ServerType_u32: number; Ports_u32: number[]; PublicIp_ip: string; ControllerName_str: string; ControllerPort_u32: number; MemberPasswordPlaintext_str: string; Weight_u32: number; ControllerOnly_bool: boolean };
  hubExt: Record<string, HubExt>;
}

interface HubExt {
  radius: { RadiusServerName_str: string; RadiusPort_u32: number; RadiusSecret_str: string; RadiusRetryInterval_u32: number };
  ca: { Key_u32: number; Cert_bin: string; SubjectName_utf: string; IssuerName_utf: string; Expires_dt: string }[];
  crl: { Key_u32: number; CommonName_utf: string; Serial_bin: string }[];
  natEnabled: boolean;
  nat: Record<string, unknown>;
  nextKey: number;
}

function hubExt(state: MockState, hub: string): HubExt {
  const k = hub.toLowerCase();
  state.hubExt[k] ??= {
    radius: { RadiusServerName_str: "", RadiusPort_u32: 1812, RadiusSecret_str: "", RadiusRetryInterval_u32: 500 },
    ca: [], crl: [], natEnabled: false, nextKey: 1,
    nat: {
      MacAddress_bin: Buffer.from([0x5e, 0x00, 0x00, 0x11, 0x22, 0x33]).toString("base64"), Ip_ip: "192.168.30.1", Mask_ip: "255.255.255.0",
      UseNat_bool: true, Mtu_u32: 1500, NatTcpTimeout_u32: 1800, NatUdpTimeout_u32: 60, UseDhcp_bool: true,
      DhcpLeaseIPStart_ip: "192.168.30.10", DhcpLeaseIPEnd_ip: "192.168.30.200", DhcpSubnetMask_ip: "255.255.255.0",
      DhcpExpireTimeSpan_u32: 7200, DhcpGatewayAddress_ip: "192.168.30.1", DhcpDnsServerAddress_ip: "192.168.30.1",
      DhcpDnsServerAddress2_ip: "0.0.0.0", DhcpDomainName_str: "", SaveLog_bool: true, ApplyDhcpPushRoutes_bool: false, DhcpPushRoutes_str: "",
    },
  };
  return state.hubExt[k]!;
}

function pemToDerB64(pem: string): string {
  return pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
}

function seedState(): MockState {
  const t = now();
  return {
    startTime: new Date(Date.now() - 3 * 3600_000 - 17 * 60_000).toISOString(),
    calls: [],
    ipsec: { L2TP_Raw_bool: false, L2TP_IPsec_bool: false, EtherIP_IPsec_bool: false, IPsec_Secret_str: "fake-psk", L2TP_DefaultHub_str: "DEFAULT" },
    etherIp: [],
    ovpn: { EnableOpenVPN_bool: false, OpenVPNPortList_str: "1194", EnableSSTP_bool: false },
    cert: null,
    cipher: "AES128-SHA",
    bridges: [],
    farm: { ServerType_u32: 0, Ports_u32: [], PublicIp_ip: "0.0.0.0", ControllerName_str: "", ControllerPort_u32: 443, MemberPasswordPlaintext_str: "", Weight_u32: 100, ControllerOnly_bool: false },
    hubExt: {},
    listeners: [
      { Ports_u32: 443, Enables_bool: true, Errors_bool: false },
      { Ports_u32: 992, Enables_bool: true, Errors_bool: false },
      { Ports_u32: 5555, Enables_bool: false, Errors_bool: false },
    ],
    hubs: [
      {
        HubName_str: "DEFAULT", Online_bool: true, HubType_u32: 0, CreatedTime_dt: t, AdminPassword: "",
        users: [
          { Name_str: "alice", GroupName_str: "staff", Realname_utf: "Alice Example", Note_utf: "", AuthType_u32: 1, Auth_Password_str: "x", NumLogin_u32: 12, CreatedTime_dt: t },
          { Name_str: "bob", GroupName_str: "", Realname_utf: "Bob", Note_utf: "contractor", AuthType_u32: 1, Auth_Password_str: "y", NumLogin_u32: 3, CreatedTime_dt: t },
        ],
        groups: [{ Name_str: "staff", Realname_utf: "Staff", Note_utf: "" }],
        sessions: [
          { Name_str: "SID-ALICE-1", Username_str: "alice", ClientIP_ip: "203.0.113.10", Hostname_str: "alice-laptop", LinkMode_bool: false, SecureNATMode_bool: false },
          { Name_str: "SID-SECURENAT-1", Username_str: "SecureNAT", ClientIP_ip: "0.0.0.0", Hostname_str: "SecureNAT", LinkMode_bool: false, SecureNATMode_bool: true },
        ],
        links: [{ AccountName_utf: "to-office", Online_bool: true, Connected_bool: true, Hostname_str: "vpn.example.net", TargetHubName_str: "OFFICE" }],
        access: [{ Id_u32: 1, Note_utf: "block smb", Active_bool: true, Priority_u32: 100, Discard_bool: true, Protocol_u32: 6, SrcIpAddress_ip: "0.0.0.0", DestIpAddress_ip: "0.0.0.0" }],
      },
      {
        HubName_str: "LAB", Online_bool: false, HubType_u32: 0, CreatedTime_dt: t, AdminPassword: "labpw",
        users: [], groups: [], sessions: [], links: [], access: [],
      },
    ],
  };
}

class RpcErr extends Error {
  constructor(public code: number, msg: string) { super(`Error code ${code}: ${msg}`); }
}
const ERR_HUB_NOT_FOUND = () => new RpcErr(8, "The specified Virtual Hub does not exist on the server.");
const ERR_OBJECT_NOT_FOUND = () => new RpcErr(29, "The specified object does not exist.");
const ERR_OBJECT_EXISTS = () => new RpcErr(28, "The object already exists.");
const ERR_NOT_ENOUGH_RIGHT = () => new RpcErr(52, "Insufficient administrative rights.");
const ERR_UNSUPPORTED = () => new RpcErr(33, "Unsupported.");

type P = Record<string, unknown>;

function traffic(prefix = "") {
  return {
    [`${prefix}Recv.BroadcastBytes_u64`]: 120_000, [`${prefix}Recv.BroadcastCount_u64`]: 400,
    [`${prefix}Recv.UnicastBytes_u64`]: 734_003_200, [`${prefix}Recv.UnicastCount_u64`]: 600_000,
    [`${prefix}Send.BroadcastBytes_u64`]: 90_000, [`${prefix}Send.BroadcastCount_u64`]: 300,
    [`${prefix}Send.UnicastBytes_u64`]: 1_288_490_188, [`${prefix}Send.UnicastCount_u64`]: 900_000,
  };
}

export function handle(state: MockState, method: string, p: P, hubAdmin: string | null): unknown {
  state.calls.push(method);
  const hubOf = (name = p.HubName_str as string) => {
    if (hubAdmin && name.toLowerCase() !== hubAdmin.toLowerCase()) throw ERR_NOT_ENOUGH_RIGHT();
    const h = state.hubs.find((x) => x.HubName_str.toLowerCase() === String(name).toLowerCase());
    if (!h) throw ERR_HUB_NOT_FOUND();
    return h;
  };
  const serverOnly = () => { if (hubAdmin) throw ERR_NOT_ENOUGH_RIGHT(); };

  switch (method) {
    case "Test":
      return { IntValue_u32: p.IntValue_u32 ?? 0, Int64Value_u64: 0, StrValue_str: String(p.IntValue_u32 ?? 0), UniStrValue_utf: "" };
    case "GetServerInfo":
      return {
        ServerProductName_str: "SoftEther VPN Server (64 bit) (Mock)", ServerVersionString_str: "Version 4.44 Build 9807 (Mock)",
        ServerBuildInfoString_str: "Mock build", ServerVerInt_u32: 444, ServerBuildInt_u32: 9807, ServerHostName_str: "mock-host",
        ServerType_u32: 0, ServerBuildDate_dt: "2025-04-16T04:30:26.000Z", ServerFamilyName_str: "SoftEther", OsType_u32: 3100,
        OsServicePack_u32: 0, OsSystemName_str: "Linux", OsProductName_str: "Linux", OsVendorName_str: "Mock", OsVersion_str: "6.x",
        KernelName_str: "Linux Kernel", KernelVersion_str: "6.x",
      };
    case "GetServerStatus": {
      const sessions = state.hubs.reduce((a, h) => a + h.sessions.length, 0);
      return {
        ServerType_u32: 0, NumTcpConnections_u32: sessions + 1, NumTcpConnectionsLocal_u32: sessions + 1, NumTcpConnectionsRemote_u32: 0,
        NumHubTotal_u32: state.hubs.length, NumHubStandalone_u32: state.hubs.length, NumHubStatic_u32: 0, NumHubDynamic_u32: 0,
        NumSessionsTotal_u32: sessions, NumSessionsLocal_u32: sessions, NumSessionsRemote_u32: 0, NumMacTables_u32: 4, NumIpTables_u32: 3,
        NumUsers_u32: state.hubs.reduce((a, h) => a + h.users.length, 0), NumGroups_u32: state.hubs.reduce((a, h) => a + h.groups.length, 0),
        AssignedBridgeLicenses_u32: 0, AssignedClientLicenses_u32: 0, AssignedBridgeLicensesTotal_u32: 0, AssignedClientLicensesTotal_u32: 0,
        ...traffic(), CurrentTime_dt: now(), CurrentTick_u64: 123456789, StartTime_dt: state.startTime,
        TotalMemory_u64: 16e9, UsedMemory_u64: 6e9, FreeMemory_u64: 10e9, TotalPhys_u64: 16e9, UsedPhys_u64: 6e9, FreePhys_u64: 10e9,
      };
    }
    case "GetCaps":
      return { CapsList: [{ CapsName_str: "b_support_json_rpc", CapsValue_u32: 1, CapsDescrption_utf: "JSON-RPC" }] };
    case "EnumListener": serverOnly(); return { ListenerList: state.listeners };
    case "CreateListener": {
      serverOnly();
      if (state.listeners.some((l) => l.Ports_u32 === p.Port_u32)) throw ERR_OBJECT_EXISTS();
      state.listeners.push({ Ports_u32: p.Port_u32 as number, Enables_bool: !!p.Enable_bool, Errors_bool: false });
      return p;
    }
    case "DeleteListener": {
      serverOnly();
      const i = state.listeners.findIndex((l) => l.Ports_u32 === p.Port_u32);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      state.listeners.splice(i, 1);
      return p;
    }
    case "EnableListener": {
      serverOnly();
      const l = state.listeners.find((x) => x.Ports_u32 === p.Port_u32);
      if (!l) throw ERR_OBJECT_NOT_FOUND();
      l.Enables_bool = !!p.Enable_bool;
      return p;
    }
    case "EnumHub": {
      const list = state.hubs.filter((h) => !hubAdmin || h.HubName_str.toLowerCase() === hubAdmin.toLowerCase());
      return {
        NumHub_u32: list.length,
        HubList: list.map((h) => ({
          HubName_str: h.HubName_str, Online_bool: h.Online_bool, HubType_u32: h.HubType_u32,
          NumUsers_u32: h.users.length, NumGroups_u32: h.groups.length, NumSessions_u32: h.sessions.length,
          NumMacTables_u32: h.sessions.length, NumIpTables_u32: h.sessions.length,
          LastCommTime_dt: now(), LastLoginTime_dt: h.users.length ? now() : NEVER, CreatedTime_dt: h.CreatedTime_dt,
          NumLogin_u32: h.users.reduce((a, u) => a + u.NumLogin_u32, 0), IsTrafficFilled_bool: true, ...traffic("Ex."),
        })),
      };
    }
    case "CreateHub": {
      serverOnly();
      const name = String(p.HubName_str ?? "");
      if (!name) throw new RpcErr(9, "Invalid parameter.");
      if (state.hubs.some((h) => h.HubName_str.toLowerCase() === name.toLowerCase())) throw ERR_OBJECT_EXISTS();
      state.hubs.push({ HubName_str: name, Online_bool: !!p.Online_bool, HubType_u32: 0, CreatedTime_dt: now(), AdminPassword: String(p.AdminPasswordPlainText_str ?? ""), users: [], groups: [], sessions: [], links: [], access: [] });
      return p;
    }
    case "DeleteHub": {
      serverOnly();
      const h = hubOf();
      state.hubs.splice(state.hubs.indexOf(h), 1);
      return p;
    }
    case "SetHubOnline": hubOf().Online_bool = !!p.Online_bool; return p;
    case "GetHubStatus": {
      const h = hubOf();
      return {
        HubName_str: h.HubName_str, Online_bool: h.Online_bool, HubType_u32: h.HubType_u32,
        NumSessions_u32: h.sessions.length, NumSessionsClient_u32: h.sessions.filter((s) => !s.SecureNATMode_bool).length,
        NumSessionsBridge_u32: 0, NumAccessLists_u32: h.access.length, NumUsers_u32: h.users.length, NumGroups_u32: h.groups.length,
        NumMacTables_u32: h.sessions.length, NumIpTables_u32: h.sessions.length, ...traffic(),
        SecureNATEnabled_bool: hubExt(state, h.HubName_str).natEnabled, LastCommTime_dt: now(), LastLoginTime_dt: now(),
        CreatedTime_dt: h.CreatedTime_dt, NumLogin_u32: 15,
      };
    }
    case "GetSecureNATStatus": hubOf(); return { HubName_str: p.HubName_str, NumTcpSessions_u32: 2, NumUdpSessions_u32: 1, NumIcmpSessions_u32: 0, NumDnsSessions_u32: 1, NumDhcpClients_u32: 1, IsKernelMode_bool: false, IsRawIpMode_bool: false };
    case "EnumUser": {
      const h = hubOf();
      return {
        HubName_str: h.HubName_str,
        UserList: h.users.map((u) => ({
          Name_str: u.Name_str, GroupName_str: u.GroupName_str, Realname_utf: u.Realname_utf, Note_utf: u.Note_utf,
          AuthType_u32: u.AuthType_u32, NumLogin_u32: u.NumLogin_u32, LastLoginTime_dt: u.NumLogin_u32 ? now() : NEVER,
          DenyAccess_bool: false, IsTrafficFilled_bool: true, IsExpiresFilled_bool: false, Expires_dt: NEVER, ...traffic("Ex."),
        })),
      };
    }
    case "GetUser": {
      const h = hubOf();
      const u = h.users.find((x) => x.Name_str.toLowerCase() === String(p.Name_str).toLowerCase());
      if (!u) throw ERR_OBJECT_NOT_FOUND();
      const { hash, auth, ...pub } = u;
      return { HubName_str: h.HubName_str, ...pub, ...auth, Auth_Password_str: "", HashedKey_bin: hash ?? "", NtLmSecureHash_bin: hash ?? "", UpdatedTime_dt: u.CreatedTime_dt, ExpireTime_dt: NEVER, ...traffic() };
    }
    case "CreateUser":
    case "SetUser": {
      const h = hubOf();
      const name = String(p.Name_str ?? "");
      if (!name) throw new RpcErr(9, "Invalid parameter.");
      const existing = h.users.find((x) => x.Name_str.toLowerCase() === name.toLowerCase());
      if (method === "CreateUser" && existing) throw ERR_OBJECT_EXISTS();
      if (method === "SetUser" && !existing) throw ERR_OBJECT_NOT_FOUND();
      const grp = String(p.GroupName_str ?? "");
      if (grp && !h.groups.some((g) => g.Name_str === grp)) throw new RpcErr(37, "Group not found.");
      const u: MockUser = existing ?? { Name_str: name, GroupName_str: "", Realname_utf: "", Note_utf: "", AuthType_u32: 1, NumLogin_u32: 0, CreatedTime_dt: now() };
      u.GroupName_str = grp;
      u.Realname_utf = String(p.Realname_utf ?? "");
      u.Note_utf = String(p.Note_utf ?? "");
      u.AuthType_u32 = Number(p.AuthType_u32 ?? 1);
      // Like the real server: no password and no hashes => hash is zeroed.
      u.auth = {
        UserX_bin: p.UserX_bin ?? "", CommonName_utf: p.CommonName_utf ?? "", Serial_bin: p.Serial_bin ?? "",
        RadiusUsername_utf: p.RadiusUsername_utf ?? "", NtUsername_utf: p.NtUsername_utf ?? "",
      };
      if (p.Auth_Password_str) u.hash = Buffer.from(`h:${p.Auth_Password_str}`).toString("base64");
      else u.hash = typeof p.HashedKey_bin === "string" ? p.HashedKey_bin : "";
      if (!existing) h.users.push(u);
      return p;
    }
    case "DeleteUser": {
      const h = hubOf();
      const i = h.users.findIndex((x) => x.Name_str.toLowerCase() === String(p.Name_str).toLowerCase());
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      h.users.splice(i, 1);
      return p;
    }
    case "EnumGroup": {
      const h = hubOf();
      return { HubName_str: h.HubName_str, GroupList: h.groups.map((g) => ({ ...g, NumUsers_u32: h.users.filter((u) => u.GroupName_str === g.Name_str).length, DenyAccess_bool: false })) };
    }
    case "CreateGroup": {
      const h = hubOf();
      if (h.groups.some((g) => g.Name_str === p.Name_str)) throw ERR_OBJECT_EXISTS();
      h.groups.push({ Name_str: String(p.Name_str), Realname_utf: String(p.Realname_utf ?? ""), Note_utf: String(p.Note_utf ?? "") });
      return p;
    }
    case "DeleteGroup": {
      const h = hubOf();
      const i = h.groups.findIndex((g) => g.Name_str === p.Name_str);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      h.groups.splice(i, 1);
      return p;
    }
    case "EnumSession": {
      const h = hubOf();
      return {
        HubName_str: h.HubName_str,
        SessionList: h.sessions.map((s) => ({
          ...s, RemoteSession_bool: false, RemoteHostname_str: "", MaxNumTcp_u32: 4, CurrentNumTcp_u32: s.SecureNATMode_bool ? 0 : 2,
          PacketSize_u64: 52_428_800, PacketNum_u64: 40_000, BridgeMode_bool: false, Layer3Mode_bool: false,
          Client_BridgeMode_bool: false, Client_MonitorMode_bool: false, VLanId_u32: 0, UniqueId_bin: "", CreatedTime_dt: now(), LastCommTime_dt: now(),
        })),
      };
    }
    case "DeleteSession": {
      const h = hubOf();
      const i = h.sessions.findIndex((s) => s.Name_str === p.Name_str);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      h.sessions.splice(i, 1);
      return p;
    }
    case "EnumLink": {
      const h = hubOf();
      return { HubName_str: h.HubName_str, NumLink_u32: h.links.length, LinkList: h.links.map((l) => ({ ...l, LastError_u32: 0, ConnectedTime_dt: now() })) };
    }
    case "SetLinkOnline":
    case "SetLinkOffline": {
      const l = hubOf().links.find((x) => x.AccountName_utf === p.AccountName_utf);
      if (!l) throw ERR_OBJECT_NOT_FOUND();
      l.Online_bool = method === "SetLinkOnline";
      l.Connected_bool = l.Online_bool;
      return p;
    }
    case "DeleteLink": {
      const h = hubOf();
      const i = h.links.findIndex((x) => x.AccountName_utf === p.AccountName_utf);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      h.links.splice(i, 1);
      return p;
    }
    case "EnumAccess": {
      const h = hubOf();
      return {
        HubName_str: h.HubName_str,
        AccessList: h.access.map((a) => ({
          ...a, IsIPv6_bool: false, SrcSubnetMask_ip: "0.0.0.0", DestSubnetMask_ip: "0.0.0.0", SrcPortStart_u32: 0, SrcPortEnd_u32: 0,
          DestPortStart_u32: 445, DestPortEnd_u32: 445, SrcUsername_str: "", DestUsername_str: "",
        })),
      };
    }
    case "DeleteAccess": {
      const h = hubOf();
      const i = h.access.findIndex((a) => a.Id_u32 === p.Id_u32);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      h.access.splice(i, 1);
      return p;
    }
    case "EnumConnection":
      serverOnly();
      return { NumConnection_u32: 1, ConnectionList: [{ Name_str: "CID-1", Hostname_str: "localhost", Ip_ip: "127.0.0.1", Port_u32: 40000, ConnectedTime_dt: now(), Type_u32: 5 }] };
    case "DisconnectConnection": serverOnly(); return p;
    case "GetConfig":
      serverOnly();
      return { FileName_str: "vpn_server.config", FileData_bin: Buffer.from("# Mock vpn_server.config\ndeclare root\n{\n\tuint ConfigRevision 1\n}\n").toString("base64") };
    case "EnumLogFile":
      serverOnly();
      return { LogFiles: [{ ServerName_str: "mock-host", FilePath_str: "server_log/vpn_20261221.log", FileSize_u32: 20480, UpdatedTime_dt: now() }] };
    case "GetDDnsClientStatus": serverOnly(); throw ERR_UNSUPPORTED();
    case "GetAzureStatus": serverOnly(); return { IsEnabled_bool: false, IsConnected_bool: false };

    // ---- IPsec / EtherIP
    case "GetIPsecServices": serverOnly(); return { ...state.ipsec };
    case "SetIPsecServices": {
      serverOnly();
      const hub = String(p.L2TP_DefaultHub_str ?? "");
      if (hub && !state.hubs.some((h) => h.HubName_str.toLowerCase() === hub.toLowerCase())) throw ERR_HUB_NOT_FOUND();
      state.ipsec = {
        L2TP_Raw_bool: !!p.L2TP_Raw_bool, L2TP_IPsec_bool: !!p.L2TP_IPsec_bool, EtherIP_IPsec_bool: !!p.EtherIP_IPsec_bool,
        IPsec_Secret_str: String(p.IPsec_Secret_str ?? ""), L2TP_DefaultHub_str: hub,
      };
      return { ...state.ipsec };
    }
    case "EnumEtherIpId": serverOnly(); return { Settings: state.etherIp };
    case "AddEtherIpId": {
      serverOnly();
      if (!p.Id_str) throw new RpcErr(9, "Invalid parameter.");
      if (state.etherIp.some((e) => e.Id_str === p.Id_str)) throw ERR_OBJECT_EXISTS();
      state.etherIp.push({ Id_str: String(p.Id_str), HubName_str: String(p.HubName_str ?? ""), UserName_str: String(p.UserName_str ?? ""), Password_str: String(p.Password_str ?? "") });
      return p;
    }
    case "DeleteEtherIpId": {
      serverOnly();
      const i = state.etherIp.findIndex((e) => e.Id_str === p.Id_str);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      return state.etherIp.splice(i, 1)[0];
    }

    // ---- OpenVPN / SSTP
    case "GetOpenVpnSstpConfig": serverOnly(); return { ...state.ovpn };
    case "SetOpenVpnSstpConfig":
      serverOnly();
      state.ovpn = { EnableOpenVPN_bool: !!p.EnableOpenVPN_bool, OpenVPNPortList_str: String(p.OpenVPNPortList_str ?? ""), EnableSSTP_bool: !!p.EnableSSTP_bool };
      return { ...state.ovpn };
    case "MakeOpenVpnConfigFile": {
      serverOnly();
      // A tiny but valid empty ZIP (end-of-central-directory record only).
      const zip = new Uint8Array(22);
      zip.set([0x50, 0x4b, 0x05, 0x06]);
      return { ServerName_str: "mock-host", FilePath_str: "mock-host_openvpn_config.zip", Offset_u32: 0, Buffer_bin: Buffer.from(zip).toString("base64") };
    }

    // ---- RADIUS / CA / CRL
    // Like the real server: HubName_str comes back empty.
    case "GetHubRadius": { const h = hubOf(); return { HubName_str: "", ...hubExt(state, h.HubName_str).radius }; }
    case "SetHubRadius": {
      const h = hubOf();
      hubExt(state, h.HubName_str).radius = {
        RadiusServerName_str: String(p.RadiusServerName_str ?? ""), RadiusPort_u32: Number(p.RadiusPort_u32 ?? 1812),
        RadiusSecret_str: String(p.RadiusSecret_str ?? ""), RadiusRetryInterval_u32: Number(p.RadiusRetryInterval_u32 ?? 500),
      };
      return p;
    }
    case "EnumCa": {
      const h = hubOf();
      return { HubName_str: h.HubName_str, CAList: hubExt(state, h.HubName_str).ca.map(({ Cert_bin: _c, ...rest }) => rest) };
    }
    case "AddCa": {
      const h = hubOf();
      const e = hubExt(state, h.HubName_str);
      let subject = "CN=unknown";
      let expires = "2030-01-01T00:00:00.000Z";
      try {
        const x = new X509Certificate(Buffer.from(String(p.Cert_bin), "base64"));
        subject = x.subject.replace(/\n/g, ", ");
        expires = new Date(x.validTo).toISOString();
      } catch {
        throw new RpcErr(9, "Invalid parameter.");
      }
      e.ca.push({ Key_u32: e.nextKey++, Cert_bin: String(p.Cert_bin), SubjectName_utf: subject, IssuerName_utf: subject, Expires_dt: expires });
      return p;
    }
    case "GetCa": {
      const c = hubExt(state, hubOf().HubName_str).ca.find((x) => x.Key_u32 === p.Key_u32);
      if (!c) throw ERR_OBJECT_NOT_FOUND();
      return { HubName_str: p.HubName_str, Key_u32: c.Key_u32, Cert_bin: c.Cert_bin };
    }
    case "DeleteCa": {
      const e = hubExt(state, hubOf().HubName_str);
      const i = e.ca.findIndex((x) => x.Key_u32 === p.Key_u32);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      e.ca.splice(i, 1);
      return p;
    }
    case "EnumCrl": {
      const h = hubOf();
      return { HubName_str: h.HubName_str, CRLList: hubExt(state, h.HubName_str).crl.map((c) => ({ Key_u32: c.Key_u32, CrlInfo_utf: `CN=${c.CommonName_utf}${c.Serial_bin ? ", Serial=" + Buffer.from(c.Serial_bin, "base64").toString("hex") : ""}` })) };
    }
    case "AddCrl": {
      const e = hubExt(state, hubOf().HubName_str);
      const key = e.nextKey++;
      e.crl.push({ Key_u32: key, CommonName_utf: String(p.CommonName_utf ?? ""), Serial_bin: String(p.Serial_bin ?? "") });
      return { ...p, Key_u32: key };
    }
    case "DelCrl": {
      const e = hubExt(state, hubOf().HubName_str);
      const i = e.crl.findIndex((x) => x.Key_u32 === p.Key_u32);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      e.crl.splice(i, 1);
      return p;
    }

    // ---- server cert / cipher
    case "GetServerCert": {
      serverOnly();
      if (!state.cert) {
        const c = selfSignedCert("mock-host");
        state.cert = { Cert_bin: pemToDerB64(c.cert), Key_bin: pemToDerB64(c.key) };
      }
      return { ...state.cert };
    }
    case "SetServerCert":
      serverOnly();
      if (!p.Cert_bin || !p.Key_bin) throw new RpcErr(9, "Invalid parameter.");
      state.cert = { Cert_bin: String(p.Cert_bin), Key_bin: String(p.Key_bin) };
      return p;
    case "RegenerateServerCert": {
      serverOnly();
      const c = selfSignedCert(String(p.StrValue_str || "mock-host"));
      state.cert = { Cert_bin: pemToDerB64(c.cert), Key_bin: pemToDerB64(c.key) };
      return { IntValue_u32: 0, Int64Value_u64: 0, StrValue_str: String(p.StrValue_str ?? ""), UniStrValue_utf: "" };
    }
    case "GetServerCipher": serverOnly(); return { String_str: state.cipher };
    case "SetServerCipher": serverOnly(); state.cipher = String(p.String_str ?? ""); return p;

    // ---- SecureNAT
    case "EnableSecureNAT": hubExt(state, hubOf().HubName_str).natEnabled = true; return p;
    case "DisableSecureNAT": hubExt(state, hubOf().HubName_str).natEnabled = false; return p;
    case "GetSecureNATOption": {
      const h = hubOf(String(p.RpcHubName_str ?? ""));
      return { RpcHubName_str: h.HubName_str, ...hubExt(state, h.HubName_str).nat };
    }
    case "SetSecureNATOption": {
      const h = hubOf(String(p.RpcHubName_str ?? ""));
      const { RpcHubName_str: _n, ...rest } = p;
      hubExt(state, h.HubName_str).nat = { ...hubExt(state, h.HubName_str).nat, ...rest };
      return p;
    }
    case "EnumNAT": {
      const h = hubOf();
      if (!hubExt(state, h.HubName_str).natEnabled) return { HubName_str: h.HubName_str, NatTable: [] };
      return { HubName_str: h.HubName_str, NatTable: [{ Id_u32: 1, Protocol_u32: 0, SrcIp_ip: "192.168.30.10", SrcHost_str: "", SrcPort_u32: 50000, DestIp_ip: "198.51.100.7", DestHost_str: "example.org", DestPort_u32: 443, CreatedTime_dt: now(), LastCommTime_dt: now(), SendSize_u64: 2048, RecvSize_u64: 65536, TcpStatus_u32: 2 }] };
    }
    case "EnumDHCP": {
      const h = hubOf();
      if (!hubExt(state, h.HubName_str).natEnabled) return { HubName_str: h.HubName_str, DhcpTable: [] };
      return { HubName_str: h.HubName_str, DhcpTable: [{ Id_u32: 1, LeasedTime_dt: now(), ExpireTime_dt: now(), MacAddress_bin: Buffer.from([0x02, 0, 0, 0, 0, 1]).toString("base64"), IpAddress_ip: "192.168.30.10", Mask_u32: 0, Hostname_str: "client-1" }] };
    }

    // ---- local bridge
    case "GetBridgeSupport": serverOnly(); return { IsBridgeSupportedOs_bool: true, IsWinPcapNeeded_bool: false };
    case "EnumEthernet": serverOnly(); return { EthList: [{ DeviceName_str: "eth0", NetworkConnectionName_utf: "" }, { DeviceName_str: "eth1", NetworkConnectionName_utf: "" }] };
    case "EnumLocalBridge": serverOnly(); return { LocalBridgeList: state.bridges };
    case "AddLocalBridge": {
      serverOnly();
      hubOf(String(p.HubNameLB_str ?? ""));
      if (state.bridges.some((b) => b.DeviceName_str === p.DeviceName_str && b.HubNameLB_str === p.HubNameLB_str)) throw ERR_OBJECT_EXISTS();
      const b = { DeviceName_str: String(p.DeviceName_str), HubNameLB_str: String(p.HubNameLB_str), Online_bool: true, Active_bool: true, TapMode_bool: !!p.TapMode_bool };
      state.bridges.push(b);
      return b;
    }
    case "DeleteLocalBridge": {
      serverOnly();
      const i = state.bridges.findIndex((b) => b.DeviceName_str === p.DeviceName_str && b.HubNameLB_str === p.HubNameLB_str);
      if (i < 0) throw ERR_OBJECT_NOT_FOUND();
      return state.bridges.splice(i, 1)[0];
    }

    // ---- clustering
    case "GetFarmSetting": {
      serverOnly();
      // Like the real server: no Ports_u32 / NumPort_u32 keys when the list is empty.
      const { Ports_u32, ...rest } = state.farm;
      return Ports_u32.length ? { ...rest, NumPort_u32: Ports_u32.length, Ports_u32 } : rest;
    }
    case "SetFarmSetting": {
      serverOnly();
      const t = Number(p.ServerType_u32 ?? 0);
      if (t === 2 && !p.ControllerName_str) throw new RpcErr(9, "Invalid parameter.");
      state.farm = {
        ServerType_u32: t, Ports_u32: Array.isArray(p.Ports_u32) ? (p.Ports_u32 as number[]) : [], PublicIp_ip: String(p.PublicIp_ip ?? "0.0.0.0"),
        ControllerName_str: String(p.ControllerName_str ?? ""), ControllerPort_u32: Number(p.ControllerPort_u32 ?? 443),
        MemberPasswordPlaintext_str: "", Weight_u32: Number(p.Weight_u32 ?? 100), ControllerOnly_bool: !!p.ControllerOnly_bool,
      };
      return p;
    }
    case "EnumFarmMember":
      serverOnly();
      if (state.farm.ServerType_u32 !== 1) throw new RpcErr(46, "The connection destination is not a cluster controller.");
      return { NumFarm_u32: 1, FarmMemberList: [{ Id_u32: 1, Controller_bool: true, ConnectedTime_dt: now(), Ip_ip: "127.0.0.1", Hostname_str: "mock-host", Point_u32: 1000, NumSessions_u32: 1, NumTcpConnections_u32: 2, NumHubs_u32: state.hubs.length, AssignedClientLicense_u32: 0, AssignedBridgeLicense_u32: 0 }] };
    case "GetFarmInfo":
      serverOnly();
      if (state.farm.ServerType_u32 !== 1 || p.Id_u32 !== 1) throw ERR_OBJECT_NOT_FOUND();
      return { Id_u32: 1, Controller_bool: true, ConnectedTime_dt: now(), Ip_ip: "127.0.0.1", Hostname_str: "mock-host", Point_u32: 1000, NumPort_u32: 1, Ports_u32: [443], ServerCert_bin: "", NumFarmHub_u32: state.hubs.length, HubsList: state.hubs.map((h) => ({ HubName_str: h.HubName_str, DynamicHub_bool: false })), NumSessions_u32: 1, NumTcpConnections_u32: 2, Weight_u32: state.farm.Weight_u32 };
    case "GetFarmConnectionStatus":
      serverOnly();
      if (state.farm.ServerType_u32 !== 2) throw new RpcErr(55, "This is not a cluster member server.");
      return { Ip_ip: "127.0.0.1", Port_u32: state.farm.ControllerPort_u32, Online_bool: false, LastError_u32: 1, StartedTime_dt: now(), FirstConnectedTime_dt: NEVER, CurrentConnectedTime_dt: NEVER, NumTry_u32: 3, NumConnected_u32: 0, NumFailed_u32: 3 };
    default:
      throw ERR_UNSUPPORTED();
  }
}

export interface MockOptions {
  port?: number;
  password?: string;
  tls?: boolean;
  /** Artificial latency per call, ms. */
  latencyMs?: number;
}

export interface MockServer {
  url: string;
  port: number;
  state: MockState;
  stop(): void;
}

function selfSignedCert(cn = "localhost"): { cert: string; key: string } {
  const dir = mkdtempSync(join(tmpdir(), "se-mock-"));
  try {
    const r = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${cn.replace(/[^A-Za-z0-9.-]/g, "")}`,
      "-keyout", join(dir, "key.pem"), "-out", join(dir, "cert.pem")], { stdout: "ignore", stderr: "pipe" });
    if (r.exitCode !== 0) throw new Error("openssl failed: " + r.stderr.toString());
    return { cert: readFileSync(join(dir, "cert.pem"), "utf8"), key: readFileSync(join(dir, "key.pem"), "utf8") };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function startMockServer(opts: MockOptions = {}): MockServer {
  const password = opts.password ?? "mockpass";
  const state = seedState();
  const server = Bun.serve({
    port: opts.port ?? 0,
    hostname: "127.0.0.1",
    tls: opts.tls ? selfSignedCert() : undefined,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname !== "/api/" || req.method !== "POST") return new Response("Not found", { status: 404 });
      const hubName = req.headers.get("x-vpnadmin-hubname") || null;
      const pw = req.headers.get("x-vpnadmin-password") ?? "";
      if (hubName) {
        const hub = state.hubs.find((h) => h.HubName_str.toLowerCase() === hubName.toLowerCase());
        if (!hub || !hub.AdminPassword || hub.AdminPassword !== pw) return new Response("<html>401 Unauthorized</html>", { status: 401 });
      } else if (pw !== password) {
        return new Response("<html>401 Unauthorized</html>", { status: 401 });
      }
      let body: { id?: string; method?: string; params?: P };
      try {
        body = (await req.json()) as typeof body;
      } catch {
        return Response.json({ jsonrpc: "2.0", id: null, error: { code: 9, message: "Parameter is invalid: JSON-RPC Parse Error" } });
      }
      if (opts.latencyMs) await Bun.sleep(opts.latencyMs);
      try {
        const result = handle(state, body.method ?? "", body.params ?? {}, hubName);
        return Response.json({ jsonrpc: "2.0", id: body.id, result });
      } catch (e) {
        if (e instanceof RpcErr) return Response.json({ jsonrpc: "2.0", id: body.id, error: { code: e.code, message: e.message } });
        throw e;
      }
    },
  });
  return {
    url: `${opts.tls ? "https" : "http"}://127.0.0.1:${server.port}/api/`,
    port: server.port ?? 0,
    state,
    stop: () => server.stop(true),
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const arg = (k: string) => {
    const i = args.indexOf(k);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const m = startMockServer({
    port: Number(arg("--port") ?? 15556),
    password: arg("--password") ?? "mockpass",
    tls: args.includes("--tls"),
    latencyMs: Number(arg("--latency") ?? 0),
  });
  console.log(`Mock SoftEther JSON-RPC server on ${m.url} (password: ${arg("--password") ?? "mockpass"})`);
}
