// Typed client for the SoftEther VPN Server JSON-RPC admin API.
//
// Protocol (see vpnserver_api_doc.html in the SoftEther VPN source,
// Apache License 2.0): HTTPS POST to https://host:port/api/ with a JSON-RPC 2.0
// body; authentication via X-VPNADMIN-PASSWORD and, for Virtual Hub admin
// mode, X-VPNADMIN-HUBNAME. The server uses a self-signed certificate by
// default. This module has no UI dependencies.

import type {
  AccessItem, AzureStatus, CapsItem, ConfigFile, ConnectionItem, CreateHubParams,
  DDnsStatus, GroupItem, GroupParams, HubItem, HubStatus, LinkItem, Listener,
  LogFileItem, SecureNatStatus, ServerInfo, ServerStatus, SessionItem, TestResult,
  UserDetail, UserItem, UserParams,
} from "./types.ts";

export interface ConnectionParams {
  host: string;
  port: number;
  password: string;
  /** Set to connect in Virtual Hub admin mode. Empty or undefined = server admin. */
  hubName?: string;
  /** Accept self-signed / untrusted TLS certificates. */
  insecure?: boolean;
  /** "http" exists only for the mock server in tests. Default "https". */
  protocol?: "https" | "http";
  timeoutMs?: number;
}

/** Server returned a JSON-RPC error object (SoftEther error code + message). */
export class VpnRpcError extends Error {
  constructor(public code: number, message: string, public method: string) {
    super(message);
    this.name = "VpnRpcError";
  }
}

/** Transport-level failure: network, TLS, HTTP status, bad JSON, auth. */
export class VpnTransportError extends Error {
  constructor(message: string, public status?: number, public method?: string) {
    super(message);
    this.name = "VpnTransportError";
  }
  get isAuthError(): boolean {
    return this.status === 401 || this.status === 403;
  }
}

let nextId = 1;

export class VpnServerRpc {
  readonly url: string;
  constructor(readonly params: ConnectionParams) {
    const proto = params.protocol ?? "https";
    const host = params.host.includes(":") && !params.host.startsWith("[") ? `[${params.host}]` : params.host;
    this.url = `${proto}://${host}:${params.port}/api/`;
  }

  get isHubAdmin(): boolean {
    return !!this.params.hubName;
  }

  async call<T>(method: string, params: object = {}): Promise<T> {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-VPNADMIN-PASSWORD": this.params.password,
    };
    if (this.params.hubName) headers["X-VPNADMIN-HUBNAME"] = this.params.hubName;
    const body = JSON.stringify({ jsonrpc: "2.0", id: String(nextId++), method, params });
    let res: Response;
    try {
      res = await fetch(this.url, {
        method: "POST",
        headers,
        body,
        signal: AbortSignal.timeout(this.params.timeoutMs ?? 15000),
        tls: { rejectUnauthorized: !this.params.insecure },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const hint = /certificate|self[- ]signed|SSL|TLS/i.test(msg) && !this.params.insecure
        ? " (the server certificate is not trusted; enable 'Accept self-signed certificate' if you expect a self-signed cert)"
        : "";
      throw new VpnTransportError(`${method}: ${msg}${hint}`, undefined, method);
    }
    const text = await res.text();
    if (res.status === 401 || res.status === 403) {
      throw new VpnTransportError("Authentication failed: wrong password or hub name", res.status, method);
    }
    if (!res.ok) {
      throw new VpnTransportError(`${method}: HTTP ${res.status} ${res.statusText}`, res.status, method);
    }
    let json: { result?: T; error?: { code: number; message: string } };
    try {
      json = JSON.parse(text);
    } catch {
      throw new VpnTransportError(`${method}: response is not JSON`, res.status, method);
    }
    if (json.error) throw new VpnRpcError(json.error.code, json.error.message, method);
    if (json.result === undefined) throw new VpnTransportError(`${method}: empty result`, res.status, method);
    return json.result;
  }

  // ---- Server
  test(v = 1) { return this.call<TestResult>("Test", { IntValue_u32: v }); }
  getServerInfo() { return this.call<ServerInfo>("GetServerInfo"); }
  getServerStatus() { return this.call<ServerStatus>("GetServerStatus"); }
  getCaps() { return this.call<{ CapsList: CapsItem[] }>("GetCaps").then((r) => r.CapsList ?? []); }

  // ---- Listeners
  enumListener() { return this.call<{ ListenerList: Listener[] }>("EnumListener").then((r) => r.ListenerList ?? []); }
  createListener(port: number, enable = true) { return this.call("CreateListener", { Port_u32: port, Enable_bool: enable }); }
  deleteListener(port: number) { return this.call("DeleteListener", { Port_u32: port }); }
  enableListener(port: number, enable: boolean) { return this.call("EnableListener", { Port_u32: port, Enable_bool: enable }); }

  // ---- Virtual Hubs
  enumHub() { return this.call<{ NumHub_u32: number; HubList: HubItem[] }>("EnumHub").then((r) => r.HubList ?? []); }
  createHub(p: CreateHubParams) {
    return this.call("CreateHub", { HubType_u32: 0, MaxSession_u32: 0, NoEnum_bool: false, ...p });
  }
  deleteHub(hub: string) { return this.call("DeleteHub", { HubName_str: hub }); }
  setHubOnline(hub: string, online: boolean) { return this.call("SetHubOnline", { HubName_str: hub, Online_bool: online }); }
  getHubStatus(hub: string) { return this.call<HubStatus>("GetHubStatus", { HubName_str: hub }); }
  getSecureNatStatus(hub: string) { return this.call<SecureNatStatus>("GetSecureNATStatus", { HubName_str: hub }); }

  // ---- Users
  enumUser(hub: string) { return this.call<{ UserList: UserItem[] }>("EnumUser", { HubName_str: hub }).then((r) => r.UserList ?? []); }
  getUser(hub: string, name: string) { return this.call<UserDetail>("GetUser", { HubName_str: hub, Name_str: name }); }
  createUser(p: UserParams) { return this.call("CreateUser", p); }
  /**
   * SetUser replaces the whole user record. With password auth and no
   * Auth_Password_str the real server ZEROES the password hash (verified on
   * 4.44), so pass the hashes from GetUser to keep the current password.
   */
  setUser(p: UserParams) { return this.call("SetUser", p); }
  async updateUser(p: UserParams): Promise<void> {
    if (p.AuthType_u32 === 1 && !p.Auth_Password_str) {
      const cur = await this.getUser(p.HubName_str, p.Name_str);
      p = { ...p, HashedKey_bin: cur.HashedKey_bin, NtLmSecureHash_bin: cur.NtLmSecureHash_bin };
    }
    await this.setUser(p);
  }
  deleteUser(hub: string, name: string) { return this.call("DeleteUser", { HubName_str: hub, Name_str: name }); }

  // ---- Groups
  enumGroup(hub: string) { return this.call<{ GroupList: GroupItem[] }>("EnumGroup", { HubName_str: hub }).then((r) => r.GroupList ?? []); }
  createGroup(p: GroupParams) { return this.call("CreateGroup", p); }
  deleteGroup(hub: string, name: string) { return this.call("DeleteGroup", { HubName_str: hub, Name_str: name }); }

  // ---- Sessions
  enumSession(hub: string) { return this.call<{ SessionList: SessionItem[] }>("EnumSession", { HubName_str: hub }).then((r) => r.SessionList ?? []); }
  deleteSession(hub: string, name: string) { return this.call("DeleteSession", { HubName_str: hub, Name_str: name }); }

  // ---- Cascade links
  enumLink(hub: string) { return this.call<{ LinkList: LinkItem[] }>("EnumLink", { HubName_str: hub }).then((r) => r.LinkList ?? []); }
  setLinkOnline(hub: string, name: string, online: boolean) {
    return this.call(online ? "SetLinkOnline" : "SetLinkOffline", { HubName_str: hub, AccountName_utf: name });
  }
  deleteLink(hub: string, name: string) { return this.call("DeleteLink", { HubName_str: hub, AccountName_utf: name }); }

  // ---- Access lists
  enumAccess(hub: string) { return this.call<{ AccessList: AccessItem[] }>("EnumAccess", { HubName_str: hub }).then((r) => r.AccessList ?? []); }
  deleteAccess(hub: string, id: number) { return this.call("DeleteAccess", { HubName_str: hub, Id_u32: id }); }

  // ---- Extras
  enumConnection() { return this.call<{ ConnectionList: ConnectionItem[] }>("EnumConnection").then((r) => r.ConnectionList ?? []); }
  disconnectConnection(name: string) { return this.call("DisconnectConnection", { Name_str: name }); }
  getConfig() { return this.call<ConfigFile>("GetConfig"); }
  enumLogFile() { return this.call<{ LogFiles: LogFileItem[] }>("EnumLogFile").then((r) => r.LogFiles ?? []); }
  getDDnsClientStatus() { return this.call<DDnsStatus>("GetDDnsClientStatus"); }
  getAzureStatus() { return this.call<AzureStatus>("GetAzureStatus"); }
}

/** Decode the base64 FileData_bin of GetConfig into text. */
export function decodeConfig(c: ConfigFile): string {
  return Buffer.from(c.FileData_bin, "base64").toString("utf8");
}

export function errorMessage(e: unknown): string {
  if (e instanceof VpnRpcError) return `${e.message} [${e.method}, code ${e.code}]`;
  if (e instanceof Error) return e.message;
  return String(e);
}
