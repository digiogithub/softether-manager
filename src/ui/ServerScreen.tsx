// Mirrors the "Manage VPN Server" window of vpnsmgr: Virtual Hub list with
// Manage / Online / Offline / Status / Create / Delete, the listener list, and
// the server-wide buttons (status, connections, config, DDNS / Azure).

import { useEffect, useState } from "react";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { decodeConfig, errorMessage } from "../api/client.ts";
import { bytes, CONNECTION_TYPES, dateTime, HUB_TYPES, SERVER_TYPES, uptime, validHubName } from "../api/format.ts";
import type { HubItem, ServerStatus } from "../api/types.ts";
import type { Session } from "./ConnectScreen.tsx";
import { IPsecTab, OpenVpnTab } from "./ProtocolTabs.tsx";
import { BridgeTab, CertTab, ClusterTab } from "./ServerExtraTabs.tsx";
import { useAction, useLoad } from "./hooks.ts";
import { Badge, Btn, C, Check, Col, Confirm, ErrorBar, Field, KV, Modal, Panel, Row, T, Table, Tabs, Toolbar } from "./kit.tsx";

const SERVER_TABS = ["Virtual Hubs", "Listeners", "IPsec / L2TP", "OpenVPN / SSTP", "Encryption & Cert", "Local Bridge", "Clustering", "Server Status", "Connections", "Config & Logs", "DDNS / Azure"];

export function ServerScreen(props: {
  session: Session;
  onManageHub: (hub: string) => void;
  onDisconnect: () => void;
  onHubsLoaded?: (hubs: HubItem[]) => void;
}) {
  const { rpc, profile, info } = props.session;
  const hubAdmin = rpc.isHubAdmin;
  const [tab, setTab] = useState("Virtual Hubs");
  const tabs = hubAdmin ? ["Virtual Hubs"] : SERVER_TABS;

  return (
    <Col gap={12} style={{ padding: 16, flexGrow: 1, minHeight: 0 }}>
      <Row style={{ justifyContent: "space-between" }}>
        <Col gap={2}>
          <T size={17} bold>{info.ServerHostName_str} — {profile.host}:{profile.port}</T>
          <T color={C.muted}>
            {info.ServerProductName_str} · {info.ServerVersionString_str} · {SERVER_TYPES[info.ServerType_u32] ?? "?"}
            {hubAdmin ? ` · Hub admin mode (${profile.hubName})` : " · Server admin mode"}
          </T>
        </Col>
        <Btn label="Disconnect" onClick={props.onDisconnect} testId="disconnect" />
      </Row>
      <Tabs tabs={tabs} active={tab} onChange={setTab} />
      <div style={{ display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 }}>
        {tab === "Virtual Hubs" ? <HubsTab session={props.session} onManageHub={props.onManageHub} onHubsLoaded={props.onHubsLoaded} /> : null}
        {tab === "Listeners" ? <ListenersTab session={props.session} /> : null}
        {tab === "IPsec / L2TP" ? <IPsecTab session={props.session} /> : null}
        {tab === "OpenVPN / SSTP" ? <OpenVpnTab session={props.session} /> : null}
        {tab === "Encryption & Cert" ? <CertTab session={props.session} /> : null}
        {tab === "Local Bridge" ? <BridgeTab session={props.session} /> : null}
        {tab === "Clustering" ? <ClusterTab session={props.session} /> : null}
        {tab === "Server Status" ? <StatusTab session={props.session} /> : null}
        {tab === "Connections" ? <ConnectionsTab session={props.session} /> : null}
        {tab === "Config & Logs" ? <ConfigTab session={props.session} /> : null}
        {tab === "DDNS / Azure" ? <DdnsTab session={props.session} /> : null}
      </div>
    </Col>
  );
}

function HubsTab(props: { session: Session; onManageHub: (hub: string) => void; onHubsLoaded?: (hubs: HubItem[]) => void }) {
  const { rpc } = props.session;
  const hubs = useLoad(() => rpc.enumHub(), [rpc], 5000);
  const [sel, setSel] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const act = useAction(hubs.reload);
  const onLoaded = props.onHubsLoaded;

  useEffect(() => {
    if (hubs.data) onLoaded?.(hubs.data);
  }, [hubs.data, onLoaded]);

  const selHub = hubs.data?.find((h) => h.HubName_str === sel) ?? null;
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={hubs.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<HubItem>
        columns={[
          { title: "Virtual Hub Name", width: 170, render: (h) => h.HubName_str },
          { title: "Status", width: 90, render: (h) => <Badge label={h.Online_bool ? "Online" : "Offline"} color={h.Online_bool ? C.ok : C.faint} /> },
          { title: "Type", width: 90, render: (h) => HUB_TYPES[h.HubType_u32] ?? "?" },
          { title: "Users", width: 60, render: (h) => h.NumUsers_u32 },
          { title: "Groups", width: 60, render: (h) => h.NumGroups_u32 },
          { title: "Sessions", width: 70, render: (h) => h.NumSessions_u32 },
          { title: "MAC", width: 50, render: (h) => h.NumMacTables_u32 },
          { title: "IP", width: 50, render: (h) => h.NumIpTables_u32 },
          { title: "Logins", width: 60, render: (h) => h.NumLogin_u32 },
          { title: "Last login", width: 150, render: (h) => dateTime(h.LastLoginTime_dt) },
          { title: "Transfer", width: 100, render: (h) => bytes((h["Ex.Recv.UnicastBytes_u64"] ?? 0) + (h["Ex.Send.UnicastBytes_u64"] ?? 0) + (h["Ex.Recv.BroadcastBytes_u64"] ?? 0) + (h["Ex.Send.BroadcastBytes_u64"] ?? 0)) },
        ]}
        rows={hubs.data ?? []}
        rowKey={(h) => h.HubName_str}
        selected={sel}
        onSelect={setSel}
        onActivate={(k) => props.onManageHub(k)}
        empty={hubs.loading ? "Loading..." : "No Virtual Hubs"}
      />
      <Toolbar>
        <Btn label="Manage Virtual Hub" kind="primary" disabled={!selHub} onClick={() => selHub && props.onManageHub(selHub.HubName_str)} testId="manage-hub" />
        <Btn label="Online" disabled={!selHub || selHub.Online_bool} onClick={() => selHub && void act.run(() => rpc.setHubOnline(selHub.HubName_str, true))} />
        <Btn label="Offline" disabled={!selHub || !selHub.Online_bool} onClick={() => selHub && void act.run(() => rpc.setHubOnline(selHub.HubName_str, false))} />
        {!rpc.isHubAdmin ? <Btn label="Create a Virtual Hub" onClick={() => setCreating(true)} testId="create-hub" /> : null}
        {!rpc.isHubAdmin ? <Btn label="Delete" kind="danger" disabled={!selHub} onClick={() => selHub && setConfirmDel(selHub.HubName_str)} testId="delete-hub" /> : null}
        <Btn label="Refresh" onClick={hubs.reload} />
      </Toolbar>
      {creating ? (
        <CreateHubDialog
          onCancel={() => setCreating(false)}
          onCreate={async (name, pw, online) => {
            const ok = await act.run(() => rpc.createHub({ HubName_str: name, AdminPasswordPlainText_str: pw, Online_bool: online }));
            if (ok) {
              setCreating(false);
              setSel(name);
            }
            return ok;
          }}
        />
      ) : null}
      {confirmDel ? (
        <Confirm
          danger
          text={`Delete the Virtual Hub "${confirmDel}"? All users, groups and settings of this hub will be lost.`}
          onNo={() => setConfirmDel(null)}
          onYes={() => {
            const n = confirmDel;
            setConfirmDel(null);
            void act.run(() => rpc.deleteHub(n));
          }}
        />
      ) : null}
    </Col>
  );
}

function CreateHubDialog(props: { onCancel: () => void; onCreate: (name: string, pw: string, online: boolean) => Promise<boolean> }) {
  const [name, setName] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [online, setOnline] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const submit = () => {
    if (!validHubName(name)) return setErr("Hub name: 1-64 chars, letters, digits, '-', '_' or '.'");
    if (pw !== pw2) return setErr("Passwords do not match");
    void props.onCreate(name, pw, online);
  };
  return (
    <Modal title="Create a Virtual Hub" onClose={props.onCancel}>
      <ErrorBar error={err} />
      <Field label="Virtual Hub name" value={name} onChange={setName} autoFocus testId="hub-name" width={420} />
      <Field label="Hub administrator password (optional)" value={pw} onChange={setPw} secret width={420} />
      <Field label="Confirm password" value={pw2} onChange={setPw2} secret width={420} onSubmit={submit} />
      <Check label="Online" value={online} onChange={setOnline} />
      <Row style={{ justifyContent: "flex-end" }}>
        <Btn label="Cancel" onClick={props.onCancel} />
        <Btn label="OK" kind="primary" onClick={submit} testId="hub-create-ok" />
      </Row>
    </Modal>
  );
}

function ListenersTab(props: { session: Session }) {
  const { rpc } = props.session;
  const ls = useLoad(() => rpc.enumListener(), [rpc]);
  const [sel, setSel] = useState<string | null>(null);
  const [port, setPort] = useState("");
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const act = useAction(ls.reload);
  const cur = ls.data?.find((l) => String(l.Ports_u32) === sel) ?? null;
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={ls.error ?? act.error} onClose={() => act.setError(null)} />
      <Table
        columns={[
          { title: "Port number", width: 160, render: (l) => `TCP ${l.Ports_u32}` },
          { title: "Status", width: 160, render: (l) => <Badge label={l.Errors_bool ? "Error" : l.Enables_bool ? "Listening" : "Stopped"} color={l.Errors_bool ? C.err : l.Enables_bool ? C.ok : C.faint} /> },
        ]}
        rows={ls.data ?? []}
        rowKey={(l) => String(l.Ports_u32)}
        selected={sel}
        onSelect={setSel}
        empty={ls.loading ? "Loading..." : "No listeners"}
      />
      <Row style={{ alignItems: "flex-end" }}>
        <Field label="New listener port" value={port} onChange={(v) => setPort(v.replace(/\D/g, ""))} width={140} />
        <Btn label="Create" disabled={!port} onClick={() => void act.run(() => rpc.createListener(Number(port), true)).then((ok) => ok && setPort(""))} />
        <Btn label="Start" disabled={!cur || cur.Enables_bool} onClick={() => cur && void act.run(() => rpc.enableListener(cur.Ports_u32, true))} />
        <Btn label="Stop" disabled={!cur || !cur.Enables_bool} onClick={() => cur && void act.run(() => rpc.enableListener(cur.Ports_u32, false))} />
        <Btn label="Delete" kind="danger" disabled={!cur} onClick={() => cur && setConfirmDel(cur.Ports_u32)} />
      </Row>
      <T size={12} color={C.faint}>Deleting or stopping the listener you are connected through will cut this admin session.</T>
      {confirmDel !== null ? (
        <Confirm danger text={`Delete TCP listener ${confirmDel}?`} onNo={() => setConfirmDel(null)} onYes={() => { const p = confirmDel; setConfirmDel(null); void act.run(() => rpc.deleteListener(p)); }} />
      ) : null}
    </Col>
  );
}

function trafficTotal(s: ServerStatus) {
  return {
    recv: s["Recv.UnicastBytes_u64"] + s["Recv.BroadcastBytes_u64"],
    send: s["Send.UnicastBytes_u64"] + s["Send.BroadcastBytes_u64"],
  };
}

function StatusTab(props: { session: Session }) {
  const { rpc, info } = props.session;
  const st = useLoad(() => rpc.getServerStatus(), [rpc], 3000);
  const s = st.data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={st.error} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <Panel title="Server status" style={{ flexGrow: 1, flexBasis: 0 }}>
          {s ? (
            <KV
              items={[
                ["Server type", SERVER_TYPES[s.ServerType_u32] ?? "?"],
                ["Started", dateTime(s.StartTime_dt)],
                ["Uptime", uptime(s.StartTime_dt, s.CurrentTime_dt)],
                ["Virtual Hubs", `${s.NumHubTotal_u32} (standalone ${s.NumHubStandalone_u32}, static ${s.NumHubStatic_u32}, dynamic ${s.NumHubDynamic_u32})`],
                ["Sessions", `${s.NumSessionsTotal_u32} (local ${s.NumSessionsLocal_u32}, remote ${s.NumSessionsRemote_u32})`],
                ["TCP connections", `${s.NumTcpConnections_u32} (local ${s.NumTcpConnectionsLocal_u32}, remote ${s.NumTcpConnectionsRemote_u32})`],
                ["MAC / IP tables", `${s.NumMacTables_u32} / ${s.NumIpTables_u32}`],
                ["Users / Groups", `${s.NumUsers_u32} / ${s.NumGroups_u32}`],
                ["Received", `${bytes(trafficTotal(s).recv)} (unicast ${bytes(s["Recv.UnicastBytes_u64"])}, ${s["Recv.UnicastCount_u64"]} pkts)`],
                ["Sent", `${bytes(trafficTotal(s).send)} (unicast ${bytes(s["Send.UnicastBytes_u64"])}, ${s["Send.UnicastCount_u64"]} pkts)`],
                ["Memory (process)", s.TotalMemory_u64 ? `${bytes(s.UsedMemory_u64)} used of ${bytes(s.TotalMemory_u64)}` : "-"],
                ["Physical memory", s.TotalPhys_u64 ? `${bytes(s.UsedPhys_u64)} used of ${bytes(s.TotalPhys_u64)}` : "-"],
              ]}
            />
          ) : (
            <T color={C.faint}>Loading...</T>
          )}
        </Panel>
        <Panel title="Server information" style={{ flexGrow: 1, flexBasis: 0 }}>
          <KV
            items={[
              ["Product", info.ServerProductName_str],
              ["Version", info.ServerVersionString_str],
              ["Build", info.ServerBuildInfoString_str],
              ["Build date", dateTime(info.ServerBuildDate_dt)],
              ["Host name", info.ServerHostName_str],
              ["OS", `${info.OsSystemName_str} / ${info.OsProductName_str}`],
              ["OS vendor / version", `${info.OsVendorName_str} / ${info.OsVersion_str}`],
              ["Kernel", `${info.KernelName_str} ${info.KernelVersion_str}`],
            ]}
            labelWidth={150}
          />
        </Panel>
      </Row>
    </div>
  );
}

function ConnectionsTab(props: { session: Session }) {
  const { rpc } = props.session;
  const cs = useLoad(() => rpc.enumConnection(), [rpc]);
  const [sel, setSel] = useState<string | null>(null);
  const act = useAction(cs.reload);
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={cs.error ?? act.error} onClose={() => act.setError(null)} />
      <Table
        columns={[
          { title: "Connection name", width: 160, render: (c) => c.Name_str },
          { title: "Connection source", width: 260, render: (c) => `${c.Hostname_str} (${c.Ip_ip}:${c.Port_u32})` },
          { title: "Connected at", width: 170, render: (c) => dateTime(c.ConnectedTime_dt) },
          { title: "Type", width: 160, render: (c) => CONNECTION_TYPES[c.Type_u32] ?? String(c.Type_u32) },
        ]}
        rows={cs.data ?? []}
        rowKey={(c) => c.Name_str}
        selected={sel}
        onSelect={setSel}
        empty={cs.loading ? "Loading..." : "No connections"}
      />
      <Toolbar>
        <Btn label="Disconnect" kind="danger" disabled={!sel} onClick={() => sel && void act.run(() => rpc.disconnectConnection(sel))} />
        <Btn label="Refresh" onClick={cs.reload} />
      </Toolbar>
    </Col>
  );
}

function ConfigTab(props: { session: Session }) {
  const { rpc, info } = props.session;
  const cfg = useLoad(() => rpc.getConfig(), [rpc]);
  const logs = useLoad(() => rpc.enumLogFile(), [rpc]);
  const [msg, setMsg] = useState<string | null>(null);
  const text = cfg.data ? decodeConfig(cfg.data) : "";
  const exportCfg = () => {
    try {
      const dir = join(homedir(), "Downloads");
      mkdirSync(dir, { recursive: true });
      const stamp = new Date().toISOString().replace(/[:.]/g, "-");
      const path = join(dir, `${info.ServerHostName_str}-vpn_server-${stamp}.config`);
      writeFileSync(path, text, { mode: 0o600 });
      setMsg(`Saved to ${path}`);
    } catch (e) {
      setMsg(`Export failed: ${errorMessage(e)}`);
    }
  };
  const preview = text.split("\n").slice(0, 400).join("\n");
  return (
    <Row gap={12} style={{ flexGrow: 1, minHeight: 0, alignItems: "stretch" }}>
      <Panel title="Server configuration (vpn_server.config)" style={{ flexGrow: 3, flexBasis: 0, minHeight: 0 }} right={<Row><Btn label="Export to ~/Downloads" small disabled={!text} onClick={exportCfg} /><Btn label="Reload" small onClick={cfg.reload} /></Row>}>
        <ErrorBar error={cfg.error} />
        {msg ? <T color={C.ok} size={12}>{msg}</T> : null}
        <T size={12} color={C.muted}>Contains password hashes and keys: keep exports private. Showing first 400 lines ({text.split("\n").length} total).</T>
        <div style={{ overflowY: "scroll", flexGrow: 1, minHeight: 0, backgroundColor: C.bg, borderRadius: 6, padding: 8 }}>
          <T mono size={12} color={C.muted}>{cfg.loading ? "Loading..." : preview}</T>
        </div>
      </Panel>
      <Panel title="Log files" style={{ flexGrow: 2, flexBasis: 0, minHeight: 0 }}>
        <ErrorBar error={logs.error} />
        <Table
          columns={[
            { title: "File", width: 230, render: (l) => l.FilePath_str },
            { title: "Size", width: 80, render: (l) => bytes(l.FileSize_u32) },
            { title: "Updated", width: 150, render: (l) => dateTime(l.UpdatedTime_dt) },
          ]}
          rows={logs.data ?? []}
          rowKey={(l) => `${l.ServerName_str}/${l.FilePath_str}`}
          empty={logs.loading ? "Loading..." : "No log files"}
        />
      </Panel>
    </Row>
  );
}

function DdnsTab(props: { session: Session }) {
  const { rpc } = props.session;
  const ddns = useLoad(() => rpc.getDDnsClientStatus(), [rpc]);
  const az = useLoad(() => rpc.getAzureStatus(), [rpc]);
  return (
    <Row gap={12} style={{ alignItems: "flex-start" }}>
      <Panel title="Dynamic DNS" style={{ flexGrow: 1, flexBasis: 0 }}>
        {ddns.error ? (
          <T color={C.muted}>Not available: {ddns.error.includes("code 33") ? "the Dynamic DNS client is disabled on this server" : ddns.error}</T>
        ) : ddns.data ? (
          <KV
            items={[
              ["Hostname", ddns.data.CurrentHostName_str || "-"],
              ["FQDN", ddns.data.CurrentFqdn_str || "-"],
              ["DNS suffix", ddns.data.DnsSuffix_str || "-"],
              ["IPv4", ddns.data.CurrentIPv4_str || "-"],
              ["IPv6", ddns.data.CurrentIPv6_str || "-"],
              ["IPv4 status", ddns.data.Err_IPv4_u32 ? ddns.data.ErrStr_IPv4_utf : "OK"],
              ["IPv6 status", ddns.data.Err_IPv6_u32 ? ddns.data.ErrStr_IPv6_utf : "OK"],
            ]}
            labelWidth={120}
          />
        ) : (
          <T color={C.faint}>Loading...</T>
        )}
      </Panel>
      <Panel title="VPN Azure" style={{ flexGrow: 1, flexBasis: 0 }}>
        {az.error ? <T color={C.muted}>Not available: {az.error}</T> : az.data ? (
          <KV
            items={[
              ["Enabled", az.data.IsEnabled_bool ? "Yes" : "No"],
              ["Connected to relay", az.data.IsConnected_bool ? "Yes" : "No"],
            ]}
            labelWidth={160}
          />
        ) : (
          <T color={C.faint}>Loading...</T>
        )}
        <T size={12} color={C.faint}>Read-only in this version: changing DDNS / Azure contacts SoftEther cloud services.</T>
      </Panel>
    </Row>
  );
}
