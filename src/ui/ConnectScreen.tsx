// Mirrors the first window of the Windows "SoftEther VPN Server Manager":
// a list of saved connection settings with New / Edit / Delete / Connect.

import { useState } from "react";
import { errorMessage, VpnServerRpc } from "../api/client.ts";
import type { ServerInfo } from "../api/types.ts";
import {
  keyringAvailable, keyringClear, keyringLookup, keyringStore, loadProfiles, newProfile,
  profilesPath, saveProfiles, toConnection, type Profile,
} from "../profiles.ts";
import { Btn, C, Check, Col, ErrorBar, Field, Modal, Panel, Row, T, Table } from "./kit.tsx";

export interface Session {
  rpc: VpnServerRpc;
  profile: Profile;
  info: ServerInfo;
}

export async function connect(profile: Profile, password: string): Promise<Session> {
  const rpc = new VpnServerRpc(toConnection(profile, password));
  const info = await rpc.getServerInfo();
  return { rpc, profile, info };
}

export function ConnectScreen(props: { onConnected: (s: Session) => void }) {
  const [profiles, setProfiles] = useState<Profile[]>(() => loadProfiles());
  const [selected, setSelected] = useState<string | null>(profiles[0]?.id ?? null);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [askPassword, setAskPassword] = useState<Profile | null>(null);
  const [typedPassword, setTypedPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const hasKeyring = keyringAvailable();

  const persist = (list: Profile[]) => {
    setProfiles(list);
    try {
      saveProfiles(list);
    } catch (e) {
      setError(`Cannot save profiles: ${errorMessage(e)}`);
    }
  };

  const doConnect = async (p: Profile, password: string) => {
    setBusy(true);
    setError(null);
    try {
      const s = await connect(p, password);
      props.onConnected(s);
    } catch (e) {
      setError(`Connection to ${p.host}:${p.port} failed: ${errorMessage(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const startConnect = async (id: string | null) => {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;
    let pw: string | null = p.savePassword ? p.password : null;
    if (p.savePassword && p.useKeyring) pw = await keyringLookup(p.id);
    if (pw === null || (!p.savePassword)) {
      setTypedPassword("");
      setAskPassword(p);
      return;
    }
    await doConnect(p, pw);
  };

  const saveEdited = async (p: Profile) => {
    if (p.useKeyring && p.savePassword && p.password) {
      const ok = await keyringStore(p.id, p.password);
      if (!ok) {
        setError("secret-tool failed; password kept in the profile file instead");
        p = { ...p, useKeyring: false };
      }
    } else if (!p.useKeyring) {
      if (hasKeyring) await keyringClear(p.id);
    }
    const exists = profiles.some((x) => x.id === p.id);
    persist(exists ? profiles.map((x) => (x.id === p.id ? p : x)) : [...profiles, p]);
    setSelected(p.id);
    setEditing(null);
  };

  const sel = profiles.find((x) => x.id === selected) ?? null;

  return (
    <Col gap={14} style={{ padding: 20, flexGrow: 1 }}>
      <Row gap={12}>
        <div style={{ width: 40, height: 40, borderRadius: 8, backgroundColor: C.accent, display: "flex", alignItems: "center", justifyContent: "center" }}>
          <T size={18} bold color="#ffffff">SE</T>
        </div>
        <Col gap={2}>
          <T size={18} bold>SoftEther VPN Server Manager</T>
          <T color={C.muted}>Native Linux port (Bun + GPUIX). Manage SoftEther VPN Server / Bridge via the JSON-RPC admin API.</T>
        </Col>
      </Row>
      <ErrorBar error={error} onClose={() => setError(null)} />
      <Panel title="VPN Server connection settings" style={{ flexGrow: 1 }}>
        <Table
          columns={[
            { title: "Setting name", width: 220, render: (p: Profile) => p.name },
            { title: "VPN Server hostname", width: 220, render: (p) => `${p.host}:${p.port}` },
            { title: "Admin mode", width: 180, render: (p) => (p.hubName ? `Hub admin (${p.hubName})` : "Server admin") },
            { title: "TLS", width: 160, render: (p) => (p.protocol === "http" ? "plain HTTP (test)" : p.insecure ? "accept self-signed" : "verify cert") },
          ]}
          rows={profiles}
          rowKey={(p) => p.id}
          selected={selected}
          onSelect={setSelected}
          onActivate={(id) => void startConnect(id)}
          empty="No connection settings yet. Click 'New Setting' to add a VPN Server."
        />
        <Row style={{ justifyContent: "space-between" }}>
          <Row>
            <Btn label="New Setting" onClick={() => setEditing(newProfile())} testId="new-profile" />
            <Btn label="Edit Setting" disabled={!sel} onClick={() => sel && setEditing({ ...sel })} />
            <Btn
              label="Delete"
              disabled={!sel}
              onClick={() => {
                if (!sel) return;
                if (sel.useKeyring) void keyringClear(sel.id);
                persist(profiles.filter((x) => x.id !== sel.id));
                setSelected(null);
              }}
            />
          </Row>
          <Btn label={busy ? "Connecting..." : "Connect"} kind="primary" disabled={!sel || busy} onClick={() => void startConnect(selected)} testId="connect" />
        </Row>
        <T size={11} color={C.faint}>Profiles: {profilesPath()} (mode 0600)</T>
      </Panel>

      {editing ? <ProfileEditor profile={editing} hasKeyring={hasKeyring} onCancel={() => setEditing(null)} onSave={(p) => void saveEdited(p)} /> : null}

      {askPassword ? (
        <Modal title={`Password for ${askPassword.name}`} onClose={() => setAskPassword(null)}>
          <Field
            label={askPassword.hubName ? `Hub admin password (${askPassword.hubName})` : "Server administrator password"}
            value={typedPassword}
            onChange={setTypedPassword}
            secret
            autoFocus
            onSubmit={() => {
              const p = askPassword;
              setAskPassword(null);
              void doConnect(p, typedPassword);
            }}
          />
          <Row style={{ justifyContent: "flex-end" }}>
            <Btn label="Cancel" onClick={() => setAskPassword(null)} />
            <Btn
              label="Connect"
              kind="primary"
              onClick={() => {
                const p = askPassword;
                setAskPassword(null);
                void doConnect(p, typedPassword);
              }}
            />
          </Row>
        </Modal>
      ) : null}
    </Col>
  );
}

function ProfileEditor(props: { profile: Profile; hasKeyring: boolean; onCancel: () => void; onSave: (p: Profile) => void }) {
  const [p, setP] = useState<Profile>(props.profile);
  const [hubMode, setHubMode] = useState(!!props.profile.hubName);
  const [err, setErr] = useState<string | null>(null);
  const up = (patch: Partial<Profile>) => setP((x) => ({ ...x, ...patch }));
  const save = () => {
    const port = Number(p.port);
    if (!p.name.trim()) return setErr("Setting name is required");
    if (!p.host.trim()) return setErr("Host name is required");
    if (!Number.isInteger(port) || port < 1 || port > 65535) return setErr("Port must be 1-65535");
    if (hubMode && !p.hubName.trim()) return setErr("Virtual Hub name is required in hub admin mode");
    props.onSave({ ...p, port, hubName: hubMode ? p.hubName.trim() : "", host: p.host.trim() });
  };
  return (
    <Modal title="Connection setting" onClose={props.onCancel} width={560}>
      <ErrorBar error={err} />
      <Field label="Setting name" value={p.name} onChange={(v) => up({ name: v })} width={520} testId="pf-name" />
      <Row gap={12} style={{ alignItems: "flex-end" }}>
        <Field label="Host name" value={p.host} onChange={(v) => up({ host: v })} width={380} testId="pf-host" />
        <Field label="Port number" value={String(p.port)} onChange={(v) => up({ port: Number(v.replace(/\D/g, "")) || 0 })} width={128} testId="pf-port" />
      </Row>
      <Row gap={6}>
        <T size={12} color={C.muted}>Common ports:</T>
        {[443, 992, 1194, 5555].map((n) => (
          <Btn key={n} label={String(n)} small onClick={() => up({ port: n })} />
        ))}
      </Row>
      <Col gap={6}>
        <Row gap={16}>
          <Check label="Server admin mode" value={!hubMode} onChange={(v) => setHubMode(!v)} />
          <Check label="Virtual Hub admin mode" value={hubMode} onChange={setHubMode} />
        </Row>
        {hubMode ? <Field label="Virtual Hub name" value={p.hubName} onChange={(v) => up({ hubName: v })} width={300} /> : null}
      </Col>
      <Field label="Administrator password" value={p.password} onChange={(v) => up({ password: v })} secret width={520} testId="pf-password" />
      <Col gap={6}>
        <Check label="Save password" value={p.savePassword} onChange={(v) => up({ savePassword: v })} />
        {props.hasKeyring && p.savePassword ? (
          <Check label="Store password in desktop keyring (secret-tool) instead of the profile file" value={p.useKeyring} onChange={(v) => up({ useKeyring: v })} />
        ) : null}
        <Check label="Accept self-signed / untrusted server certificate" value={p.insecure} onChange={(v) => up({ insecure: v })} />
        <Check label="Plain HTTP (mock/test servers only)" value={p.protocol === "http"} onChange={(v) => up({ protocol: v ? "http" : "https" })} />
      </Col>
      <Row style={{ justifyContent: "flex-end" }}>
        <Btn label="Cancel" onClick={props.onCancel} />
        <Btn label="OK" kind="primary" onClick={save} testId="pf-save" />
      </Row>
    </Modal>
  );
}
