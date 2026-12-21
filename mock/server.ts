// Mock SoftEther VPN Server JSON-RPC endpoint for tests and offline UI work.
// Responses are shaped like the real API (vpnserver_api_doc.html) and like
// what a real SoftEther 4.44 server returned during development.
//
// Usage: bun mock/server.ts [--port 15556] [--password secret] [--tls]

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const now = () => new Date().toISOString();
const NEVER = "1970-01-01T09:00:00.000Z";

interface MockUser {
  Name_str: string; GroupName_str: string; Realname_utf: string; Note_utf: string;
  AuthType_u32: number; Auth_Password_str?: string; hash?: string; NumLogin_u32: number; CreatedTime_dt: string;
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
}

function seedState(): MockState {
  const t = now();
  return {
    startTime: new Date(Date.now() - 3 * 3600_000 - 17 * 60_000).toISOString(),
    calls: [],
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
        SecureNATEnabled_bool: h.sessions.some((s) => s.SecureNATMode_bool), LastCommTime_dt: now(), LastLoginTime_dt: now(),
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
      const { hash, ...pub } = u;
      return { HubName_str: h.HubName_str, ...pub, Auth_Password_str: "", HashedKey_bin: hash ?? "", NtLmSecureHash_bin: hash ?? "", UpdatedTime_dt: u.CreatedTime_dt, ExpireTime_dt: NEVER, ...traffic() };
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

function selfSignedCert(): { cert: string; key: string } {
  const dir = mkdtempSync(join(tmpdir(), "se-mock-"));
  try {
    const r = Bun.spawnSync(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost",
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
