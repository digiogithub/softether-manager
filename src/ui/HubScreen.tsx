// Mirrors vpnsmgr's "Management of Virtual Hub" window: users, groups,
// sessions, cascade connections, access lists and hub status.

import { useState } from "react";
import { readFileSync } from "node:fs";
import { b64ToHex, certSummary, serialHexToB64, toDerBase64 } from "../api/cert.ts";
import { AUTH_TYPES, bytes, dateTime, sessionKind, validUserName } from "../api/format.ts";
import type { AccessItem, GroupItem, LinkItem, SessionItem, UserItem } from "../api/types.ts";
import type { Session } from "./ConnectScreen.tsx";
import { AuthTab, SecureNatTab } from "./HubExtraTabs.tsx";
import { useAction, useLoad } from "./hooks.ts";
import { Badge, Btn, C, Col, Confirm, ErrorBar, Field, KV, Modal, Panel, PathField, Row, T, Table, Tabs, Toolbar } from "./kit.tsx";

const HUB_TABS = ["Status", "Users", "Groups", "Sessions", "SecureNAT", "Authentication", "Cascade Connections", "Access Lists"];

export function HubScreen(props: { session: Session; hub: string; onBack: () => void; initialTab?: string }) {
  const [tab, setTab] = useState(props.initialTab && HUB_TABS.includes(props.initialTab) ? props.initialTab : "Status");
  const p = { session: props.session, hub: props.hub };
  return (
    <Col gap={12} style={{ padding: 16, flexGrow: 1, minHeight: 0 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Row gap={12}>
          <Btn label="← Back" onClick={props.onBack} testId="hub-back" />
          <Col gap={2}>
            <T size={17} bold>Virtual Hub "{props.hub}"</T>
            <T color={C.muted}>{props.session.info.ServerHostName_str} · {props.session.profile.host}:{props.session.profile.port}</T>
          </Col>
        </Row>
      </Row>
      <Tabs tabs={HUB_TABS} active={tab} onChange={setTab} />
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 }}>
        {tab === "Status" ? <HubStatusTab {...p} /> : null}
        {tab === "Users" ? <UsersTab {...p} /> : null}
        {tab === "Groups" ? <GroupsTab {...p} /> : null}
        {tab === "Sessions" ? <SessionsTab {...p} /> : null}
        {tab === "SecureNAT" ? <SecureNatTab {...p} /> : null}
        {tab === "Authentication" ? <AuthTab {...p} /> : null}
        {tab === "Cascade Connections" ? <LinksTab {...p} /> : null}
        {tab === "Access Lists" ? <AccessTab {...p} /> : null}
      </div>
    </Col>
  );
}

interface TabProps {
  session: Session;
  hub: string;
}

function HubStatusTab({ session, hub }: TabProps) {
  const st = useLoad(() => session.rpc.getHubStatus(hub), [session.rpc, hub], 3000);
  const nat = useLoad(() => session.rpc.getSecureNatStatus(hub).catch(() => null), [session.rpc, hub]);
  const act = useAction(st.reload);
  const s = st.data;
  return (
    <Col gap={12}>
      <ErrorBar error={st.error ?? act.error} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <Panel title="Virtual Hub status" style={{ flexGrow: 1, flexBasis: 0 }} right={s ? <Badge label={s.Online_bool ? "Online" : "Offline"} color={s.Online_bool ? C.ok : C.faint} /> : null}>
          {s ? (
            <KV
              items={[
                ["Sessions", `${s.NumSessions_u32} (client ${s.NumSessionsClient_u32}, bridge ${s.NumSessionsBridge_u32})`],
                ["Users / Groups", `${s.NumUsers_u32} / ${s.NumGroups_u32}`],
                ["Access lists", String(s.NumAccessLists_u32)],
                ["MAC / IP tables", `${s.NumMacTables_u32} / ${s.NumIpTables_u32}`],
                ["SecureNAT", s.SecureNATEnabled_bool ? "Enabled" : "Disabled"],
                ["Logins", String(s.NumLogin_u32)],
                ["Created", dateTime(s.CreatedTime_dt)],
                ["Last login", dateTime(s.LastLoginTime_dt)],
                ["Last communication", dateTime(s.LastCommTime_dt)],
                ["Received", `${bytes(s["Recv.UnicastBytes_u64"] + s["Recv.BroadcastBytes_u64"])} (${s["Recv.UnicastCount_u64"] + s["Recv.BroadcastCount_u64"]} pkts)`],
                ["Sent", `${bytes(s["Send.UnicastBytes_u64"] + s["Send.BroadcastBytes_u64"])} (${s["Send.UnicastCount_u64"] + s["Send.BroadcastCount_u64"]} pkts)`],
              ]}
            />
          ) : (
            <T color={C.faint}>Loading...</T>
          )}
          <Row>
            <Btn label="Online" disabled={!s || s.Online_bool} onClick={() => void act.run(() => session.rpc.setHubOnline(hub, true))} />
            <Btn label="Offline" disabled={!s || !s.Online_bool} onClick={() => void act.run(() => session.rpc.setHubOnline(hub, false))} />
          </Row>
        </Panel>
        {nat.data && s?.SecureNATEnabled_bool ? (
          <Panel title="SecureNAT" style={{ flexGrow: 1, flexBasis: 0 }}>
            <KV
              items={[
                ["TCP sessions", String(nat.data.NumTcpSessions_u32)],
                ["UDP sessions", String(nat.data.NumUdpSessions_u32)],
                ["ICMP sessions", String(nat.data.NumIcmpSessions_u32)],
                ["DNS sessions", String(nat.data.NumDnsSessions_u32)],
                ["DHCP clients", String(nat.data.NumDhcpClients_u32)],
                ["Kernel mode", nat.data.IsKernelMode_bool ? "Yes" : "No"],
              ]}
              labelWidth={130}
            />
          </Panel>
        ) : null}
      </Row>
    </Col>
  );
}

// ---------------------------------------------------------------- users

interface UserForm {
  name: string;
  group: string;
  realname: string;
  note: string;
  authType: number;
  password: string;
  password2: string;
  /** AuthType 2: fixed certificate, DER base64 (from GetUser or a file). */
  certB64: string;
  certPath: string;
  /** AuthType 3: CN and optional serial (hex) restriction. */
  cn: string;
  serialHex: string;
  /** AuthType 4 / 5: external user name (blank = same as user name). */
  radiusName: string;
  ntName: string;
}

const EMPTY_AUTH = { certB64: "", certPath: "", cn: "", serialHex: "", radiusName: "", ntName: "" };

function UsersTab({ session, hub }: TabProps) {
  const rpc = session.rpc;
  const users = useLoad(() => rpc.enumUser(hub), [rpc, hub]);
  const groups = useLoad(() => rpc.enumGroup(hub), [rpc, hub]);
  const [sel, setSel] = useState<string | null>(null);
  const [form, setForm] = useState<{ mode: "create" | "edit"; data: UserForm } | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const act = useAction(users.reload);

  const openEdit = async (name: string) => {
    await act.run(async () => {
      const u = await rpc.getUser(hub, name);
      setForm({ mode: "edit", data: { name: u.Name_str, group: u.GroupName_str, realname: u.Realname_utf, note: u.Note_utf, authType: u.AuthType_u32, password: "", password2: "",
        certB64: u.UserX_bin ?? "", certPath: "", cn: u.CommonName_utf ?? "", serialHex: b64ToHex(u.Serial_bin), radiusName: u.RadiusUsername_utf ?? "", ntName: u.NtUsername_utf ?? "" } });
    });
  };

  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={users.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<UserItem>
        columns={[
          { title: "User name", width: 150, render: (u) => u.Name_str },
          { title: "Full name", width: 150, render: (u) => u.Realname_utf },
          { title: "Group", width: 110, render: (u) => u.GroupName_str || "-" },
          { title: "Description", width: 150, render: (u) => u.Note_utf },
          { title: "Auth method", width: 130, render: (u) => AUTH_TYPES[u.AuthType_u32] ?? "?" },
          { title: "Logins", width: 60, render: (u) => u.NumLogin_u32 },
          { title: "Last login", width: 150, render: (u) => dateTime(u.LastLoginTime_dt) },
          { title: "Expires", width: 100, render: (u) => (u.IsExpiresFilled_bool && dateTime(u.Expires_dt) !== "-" ? dateTime(u.Expires_dt) : "No expiry") },
        ]}
        rows={users.data ?? []}
        rowKey={(u) => u.Name_str}
        selected={sel}
        onSelect={setSel}
        onActivate={(k) => void openEdit(k)}
        empty={users.loading ? "Loading..." : "No users"}
      />
      <Toolbar>
        <Btn label="New" kind="primary" onClick={() => setForm({ mode: "create", data: { name: "", group: "", realname: "", note: "", authType: 1, password: "", password2: "", ...EMPTY_AUTH } })} testId="user-new" />
        <Btn label="Edit" disabled={!sel} onClick={() => sel && void openEdit(sel)} />
        <Btn label="Delete" kind="danger" disabled={!sel} onClick={() => sel && setConfirmDel(sel)} />
        <Btn label="Refresh" onClick={users.reload} />
      </Toolbar>
      {form ? (
        <UserDialog
          mode={form.mode}
          initial={form.data}
          groups={groups.data ?? []}
          onCancel={() => setForm(null)}
          onSave={async (f) => {
            const params = {
              HubName_str: hub, Name_str: f.name, GroupName_str: f.group, Realname_utf: f.realname, Note_utf: f.note,
              AuthType_u32: f.authType, ...(f.authType === 1 && f.password ? { Auth_Password_str: f.password } : {}),
              ...(f.authType === 2 ? { UserX_bin: f.certB64 } : {}),
              ...(f.authType === 3 ? { CommonName_utf: f.cn, Serial_bin: serialHexToB64(f.serialHex) } : {}),
              ...(f.authType === 4 ? { RadiusUsername_utf: f.radiusName } : {}),
              ...(f.authType === 5 ? { NtUsername_utf: f.ntName } : {}),
            };
            const ok = await act.run(() => (form.mode === "create" ? rpc.createUser(params) : rpc.updateUser(params)));
            if (ok) {
              setForm(null);
              setSel(f.name);
            }
          }}
        />
      ) : null}
      {confirmDel ? (
        <Confirm danger text={`Delete user "${confirmDel}"?`} onNo={() => setConfirmDel(null)} onYes={() => { const n = confirmDel; setConfirmDel(null); void act.run(() => rpc.deleteUser(hub, n)); }} />
      ) : null}
    </Col>
  );
}

function UserDialog(props: { mode: "create" | "edit"; initial: UserForm; groups: GroupItem[]; onCancel: () => void; onSave: (f: UserForm) => void }) {
  const [f, setF] = useState(props.initial);
  const [err, setErr] = useState<string | null>(null);
  const up = (p: Partial<UserForm>) => setF((x) => ({ ...x, ...p }));
  const submit = () => {
    let out = f;
    if (!validUserName(f.name)) return setErr("User name: letters, digits, '-', '_', '.', '@'");
    if (f.authType === 2) {
      if (f.certPath) {
        try {
          const der = toDerBase64(readFileSync(f.certPath));
          if (!certSummary(der)) return setErr("Not a valid X.509 certificate");
          out = { ...f, certB64: der };
        } catch (e) {
          return setErr(`Cannot read certificate: ${e instanceof Error ? e.message : e}`);
        }
      }
      if (!out.certB64) return setErr("Select the user's certificate file");
    }
    if (f.authType === 1) {
      if (props.mode === "create" && !f.password) return setErr("Password is required");
      if (f.password !== f.password2) return setErr("Passwords do not match");
    }
    props.onSave(out);
  };
  return (
    <Modal title={props.mode === "create" ? "Create New User" : `User Properties: ${f.name}`} onClose={props.onCancel} width={540}>
      <ErrorBar error={err} />
      {props.mode === "create" ? <Field label="User name" value={f.name} onChange={(v) => up({ name: v })} autoFocus width={500} testId="user-name" /> : null}
      <Row gap={12}>
        <Field label="Full name" value={f.realname} onChange={(v) => up({ realname: v })} width={244} />
        <Field label="Description" value={f.note} onChange={(v) => up({ note: v })} width={244} />
      </Row>
      <Col gap={4}>
        <T size={12} color={C.muted}>Group</T>
        <Row gap={6} style={{ flexWrap: "wrap" }}>
          <Btn label="(none)" small kind={f.group === "" ? "primary" : "normal"} onClick={() => up({ group: "" })} />
          {props.groups.map((g) => (
            <Btn key={g.Name_str} label={g.Name_str} small kind={f.group === g.Name_str ? "primary" : "normal"} onClick={() => up({ group: g.Name_str })} />
          ))}
        </Row>
      </Col>
      <Col gap={4}>
        <T size={12} color={C.muted}>Auth type</T>
        <Row gap={6} style={{ flexWrap: "wrap" }}>
          {[0, 1, 2, 3, 4, 5].map((a) => (
            <Btn key={a} label={AUTH_TYPES[a]!} small kind={f.authType === a ? "primary" : "normal"} onClick={() => up({ authType: a })} testId={`user-auth-${a}`} />
          ))}
        </Row>
      </Col>
      {f.authType === 2 ? (
        <Col gap={6}>
          <PathField label="Client certificate file (PEM or DER)" value={f.certPath} onChange={(v) => up({ certPath: v })} width={500} />
          {f.certB64 ? <T size={12} color={C.muted}>Current: {certSummary(f.certB64)?.subject ?? "unparseable certificate"}</T> : null}
        </Col>
      ) : null}
      {f.authType === 3 ? (
        <Col gap={6}>
          <Row gap={12}>
            <Field label="Required CN (blank = any)" value={f.cn} onChange={(v) => up({ cn: v })} width={244} />
            <Field label="Required serial, hex (blank = any)" value={f.serialHex} onChange={(v) => up({ serialHex: v })} width={244} />
          </Row>
          <T size={12} color={C.faint}>The certificate must be signed by a CA in this hub's trusted CA list (Authentication tab).</T>
        </Col>
      ) : null}
      {f.authType === 4 ? <Field label="User name on the RADIUS server (blank = same)" value={f.radiusName} onChange={(v) => up({ radiusName: v })} width={500} testId="user-radius-name" /> : null}
      {f.authType === 5 ? <Field label="NT domain user name (blank = same)" value={f.ntName} onChange={(v) => up({ ntName: v })} width={500} /> : null}
      {f.authType === 4 || f.authType === 5 ? <T size={12} color={C.faint}>RADIUS / NT authentication uses the hub's RADIUS server (Authentication tab). NT domain auth only works on Windows servers.</T> : null}
      {f.authType === 1 ? (
        <Row gap={12}>
          <Field label={props.mode === "edit" ? "New password (blank = keep)" : "Password"} value={f.password} onChange={(v) => up({ password: v })} secret width={244} testId="user-password" />
          <Field label="Confirm password" value={f.password2} onChange={(v) => up({ password2: v })} secret width={244} onSubmit={submit} testId="user-password2" />
        </Row>
      ) : null}
      <Row style={{ justifyContent: "flex-end" }}>
        <Btn label="Cancel" onClick={props.onCancel} />
        <Btn label="OK" kind="primary" onClick={submit} testId="user-ok" />
      </Row>
    </Modal>
  );
}

// ---------------------------------------------------------------- groups

function GroupsTab({ session, hub }: TabProps) {
  const rpc = session.rpc;
  const groups = useLoad(() => rpc.enumGroup(hub), [rpc, hub]);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [realname, setRealname] = useState("");
  const [note, setNote] = useState("");
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const act = useAction(groups.reload);
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={groups.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<GroupItem>
        columns={[
          { title: "Group name", width: 180, render: (g) => g.Name_str },
          { title: "Full name", width: 200, render: (g) => g.Realname_utf },
          { title: "Description", width: 240, render: (g) => g.Note_utf },
          { title: "Users", width: 80, render: (g) => g.NumUsers_u32 },
        ]}
        rows={groups.data ?? []}
        rowKey={(g) => g.Name_str}
        selected={sel}
        onSelect={setSel}
        empty={groups.loading ? "Loading..." : "No groups"}
      />
      <Toolbar>
        <Btn label="New" kind="primary" onClick={() => { setName(""); setRealname(""); setNote(""); setCreating(true); }} />
        <Btn label="Delete" kind="danger" disabled={!sel} onClick={() => sel && setConfirmDel(sel)} />
        <Btn label="Refresh" onClick={groups.reload} />
      </Toolbar>
      {creating ? (
        <Modal title="Create New Group" onClose={() => setCreating(false)}>
          <Field label="Group name" value={name} onChange={setName} autoFocus width={420} />
          <Field label="Full name" value={realname} onChange={setRealname} width={420} />
          <Field label="Description" value={note} onChange={setNote} width={420} />
          <Row style={{ justifyContent: "flex-end" }}>
            <Btn label="Cancel" onClick={() => setCreating(false)} />
            <Btn
              label="OK"
              kind="primary"
              disabled={!validUserName(name)}
              onClick={() => void act.run(() => rpc.createGroup({ HubName_str: hub, Name_str: name, Realname_utf: realname, Note_utf: note })).then((ok) => ok && setCreating(false))}
            />
          </Row>
        </Modal>
      ) : null}
      {confirmDel ? (
        <Confirm danger text={`Delete group "${confirmDel}"?`} onNo={() => setConfirmDel(null)} onYes={() => { const n = confirmDel; setConfirmDel(null); void act.run(() => rpc.deleteGroup(hub, n)); }} />
      ) : null}
    </Col>
  );
}

// ---------------------------------------------------------------- sessions

function SessionsTab({ session, hub }: TabProps) {
  const rpc = session.rpc;
  const ss = useLoad(() => rpc.enumSession(hub), [rpc, hub], 5000);
  const [sel, setSel] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const act = useAction(ss.reload);
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={ss.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<SessionItem>
        columns={[
          { title: "Session name", width: 190, render: (s) => s.Name_str },
          { title: "Location", width: 80, render: (s) => (s.RemoteSession_bool ? s.RemoteHostname_str : "Local") },
          { title: "User", width: 110, render: (s) => s.Username_str },
          { title: "Source host", width: 170, render: (s) => `${s.Hostname_str} (${s.ClientIP_ip})` },
          { title: "Type", width: 100, render: (s) => sessionKind(s) },
          { title: "TCP", width: 60, render: (s) => `${s.CurrentNumTcp_u32}/${s.MaxNumTcp_u32}` },
          { title: "Transfer", width: 90, render: (s) => bytes(s.PacketSize_u64) },
          { title: "Packets", width: 80, render: (s) => s.PacketNum_u64 },
          { title: "Since", width: 150, render: (s) => dateTime(s.CreatedTime_dt) },
        ]}
        rows={ss.data ?? []}
        rowKey={(s) => s.Name_str}
        selected={sel}
        onSelect={setSel}
        empty={ss.loading ? "Loading..." : "No sessions"}
      />
      <Toolbar>
        <Btn label="Disconnect" kind="danger" disabled={!sel} onClick={() => sel && setConfirmDel(sel)} />
        <Btn label="Refresh" onClick={ss.reload} />
      </Toolbar>
      {confirmDel ? (
        <Confirm danger text={`Disconnect session "${confirmDel}"?`} onNo={() => setConfirmDel(null)} onYes={() => { const n = confirmDel; setConfirmDel(null); void act.run(() => rpc.deleteSession(hub, n)); }} />
      ) : null}
    </Col>
  );
}

// ---------------------------------------------------------------- cascade

function LinksTab({ session, hub }: TabProps) {
  const rpc = session.rpc;
  const ls = useLoad(() => rpc.enumLink(hub), [rpc, hub], 5000);
  const [sel, setSel] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const act = useAction(ls.reload);
  const cur = ls.data?.find((l) => l.AccountName_utf === sel) ?? null;
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={ls.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<LinkItem>
        columns={[
          { title: "Setting name", width: 200, render: (l) => l.AccountName_utf },
          { title: "Status", width: 120, render: (l) => <Badge label={!l.Online_bool ? "Offline" : l.Connected_bool ? "Online (connected)" : `Connecting${l.LastError_u32 ? ` (err ${l.LastError_u32})` : ""}`} color={!l.Online_bool ? C.faint : l.Connected_bool ? C.ok : C.warn} /> },
          { title: "Connected at", width: 160, render: (l) => (l.Connected_bool ? dateTime(l.ConnectedTime_dt) : "-") },
          { title: "Destination server", width: 200, render: (l) => l.Hostname_str },
          { title: "Destination hub", width: 140, render: (l) => l.TargetHubName_str },
        ]}
        rows={ls.data ?? []}
        rowKey={(l) => l.AccountName_utf}
        selected={sel}
        onSelect={setSel}
        empty={ls.loading ? "Loading..." : "No cascade connections"}
      />
      <Toolbar>
        <Btn label="Online" disabled={!cur || cur.Online_bool} onClick={() => cur && void act.run(() => rpc.setLinkOnline(hub, cur.AccountName_utf, true))} />
        <Btn label="Offline" disabled={!cur || !cur.Online_bool} onClick={() => cur && void act.run(() => rpc.setLinkOnline(hub, cur.AccountName_utf, false))} />
        <Btn label="Delete" kind="danger" disabled={!cur} onClick={() => cur && setConfirmDel(cur.AccountName_utf)} />
        <Btn label="Refresh" onClick={ls.reload} />
      </Toolbar>
      <T size={12} color={C.faint}>Creating / editing cascade connections is not implemented yet (needs the full client-option editor).</T>
      {confirmDel ? (
        <Confirm danger text={`Delete cascade connection "${confirmDel}"?`} onNo={() => setConfirmDel(null)} onYes={() => { const n = confirmDel; setConfirmDel(null); void act.run(() => rpc.deleteLink(hub, n)); }} />
      ) : null}
    </Col>
  );
}

// ---------------------------------------------------------------- access lists

const PROTO: Record<number, string> = { 0: "Any", 1: "ICMPv4", 6: "TCP", 17: "UDP", 58: "ICMPv6" };

function AccessTab({ session, hub }: TabProps) {
  const rpc = session.rpc;
  const al = useLoad(() => rpc.enumAccess(hub), [rpc, hub]);
  const [sel, setSel] = useState<string | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const act = useAction(al.reload);
  const ip = (a: string, m: string) => (a === "0.0.0.0" && m === "0.0.0.0" ? "any" : `${a}/${m}`);
  const ports = (s: number, e: number) => (s === 0 && e === 0 ? "" : s === e ? `:${s}` : `:${s}-${e}`);
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={al.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<AccessItem>
        columns={[
          { title: "ID", width: 40, render: (a) => a.Id_u32 },
          { title: "Action", width: 70, render: (a) => <Badge label={a.Discard_bool ? "Discard" : "Pass"} color={a.Discard_bool ? C.err : C.ok} /> },
          { title: "State", width: 70, render: (a) => (a.Active_bool ? "Enabled" : "Disabled") },
          { title: "Priority", width: 60, render: (a) => a.Priority_u32 },
          { title: "Memo", width: 150, render: (a) => a.Note_utf },
          { title: "Protocol", width: 70, render: (a) => PROTO[a.Protocol_u32] ?? String(a.Protocol_u32) },
          { title: "Source", width: 180, render: (a) => (a.IsIPv6_bool ? "IPv6" : ip(a.SrcIpAddress_ip, a.SrcSubnetMask_ip)) + ports(a.SrcPortStart_u32, a.SrcPortEnd_u32) + (a.SrcUsername_str ? ` user=${a.SrcUsername_str}` : "") },
          { title: "Destination", width: 180, render: (a) => (a.IsIPv6_bool ? "IPv6" : ip(a.DestIpAddress_ip, a.DestSubnetMask_ip)) + ports(a.DestPortStart_u32, a.DestPortEnd_u32) + (a.DestUsername_str ? ` user=${a.DestUsername_str}` : "") },
        ]}
        rows={al.data ?? []}
        rowKey={(a) => String(a.Id_u32)}
        selected={sel}
        onSelect={setSel}
        empty={al.loading ? "Loading..." : "No access list rules"}
      />
      <Toolbar>
        <Btn label="Delete" kind="danger" disabled={!sel} onClick={() => sel && setConfirmDel(Number(sel))} />
        <Btn label="Refresh" onClick={al.reload} />
      </Toolbar>
      <T size={12} color={C.faint}>Adding / editing access list rules is not implemented yet (read + delete only).</T>
      {confirmDel !== null ? (
        <Confirm danger text={`Delete access list rule #${confirmDel}?`} onNo={() => setConfirmDel(null)} onYes={() => { const n = confirmDel; setConfirmDel(null); void act.run(() => rpc.deleteAccess(hub, n)); }} />
      ) : null}
    </Col>
  );
}

