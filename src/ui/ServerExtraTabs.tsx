// Server-wide settings: encryption & server certificate, local bridge and
// clustering (vpnsmgr: "Encryption and Network", "Local Bridge Setting",
// "Clustering Configuration").

import { useEffect, useState } from "react";
import { readFileSync } from "node:fs";
import { errorMessage, SERVER_CIPHERS } from "../api/client.ts";
import { certSummary, derToPem, toDerBase64 } from "../api/cert.ts";
import { dateTime } from "../api/format.ts";
import type { FarmMember, FarmSetting, LocalBridge } from "../api/types.ts";
import { downloadsDir, saveBinary } from "../files.ts";
import type { Session } from "./ConnectScreen.tsx";
import { useAction, useLoad } from "./hooks.ts";
import { Badge, Btn, C, Check, Choice, Col, Confirm, ErrorBar, Field, KV, Modal, Note, Panel, PathField, Row, T, Table, Toolbar } from "./kit.tsx";

// ---------------------------------------------------------------- encryption & cert

export function CertTab(props: { session: Session }) {
  const { rpc, info } = props.session;
  const cert = useLoad(() => rpc.getServerCert(), [rpc]);
  const cipher = useLoad(() => rpc.getServerCipher(), [rpc]);
  const [cipherSel, setCipherSel] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [regen, setRegen] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const act = useAction(() => {
    cert.reload();
    cipher.reload();
  });
  useEffect(() => {
    if (cipher.data) setCipherSel(cipher.data);
  }, [cipher.data]);
  const s = cert.data ? certSummary(cert.data.Cert_bin) : null;
  const exportCert = () => {
    if (!cert.data) return;
    try {
      const path = saveBinary(downloadsDir(), `${info.ServerHostName_str}-server-cert.pem`, derToPem(cert.data.Cert_bin));
      setMsg(`Certificate saved to ${path} (the private key is not exported)`);
    } catch (e) {
      setMsg(`Export failed: ${errorMessage(e)}`);
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={cert.error ?? cipher.error ?? act.error} onClose={() => act.setError(null)} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <Panel title="Server certificate" style={{ flexGrow: 3, flexBasis: 0 }}>
          {s ? (
            <KV
              labelWidth={120}
              items={[
                ["Subject", s.subject],
                ["Issuer", s.issuer],
                ["Valid from", s.validFrom],
                ["Valid to", s.validTo],
                ["Serial", s.serial],
                ["SHA-256", s.fingerprint256],
              ]}
            />
          ) : (
            <T color={C.faint}>{cert.loading ? "Loading..." : "Cannot parse certificate"}</T>
          )}
          <Toolbar>
            <Btn label="Export certificate (PEM)" disabled={!cert.data} onClick={exportCert} />
            <Btn label="Import certificate + key" onClick={() => setImporting(true)} testId="cert-import" />
            <Btn label="Regenerate self-signed" onClick={() => setRegen(info.ServerHostName_str)} testId="cert-regen" />
          </Toolbar>
          <Note ok={msg} />
          <T size={12} color={C.faint}>Changing the certificate restarts TLS; clients that pinned the old certificate (OpenVPN profiles, Windows SSTP) need the new one.</T>
        </Panel>
        <Panel title="Encryption algorithm (TLS cipher)" style={{ flexGrow: 2, flexBasis: 0 }}>
          <T color={C.muted}>Current: {cipher.data ?? "..."}</T>
          <Choice value={cipherSel ?? ""} options={SERVER_CIPHERS.map((c) => ({ value: c, label: c }))} onChange={setCipherSel} testIdPrefix="cipher" />
          <Btn label="Apply" kind="primary" disabled={!cipherSel || cipherSel === cipher.data} onClick={() => cipherSel && void act.run(() => rpc.setServerCipher(cipherSel))} testId="cipher-save" />
        </Panel>
      </Row>
      {regen !== null ? (
        <Modal title="Regenerate server certificate" onClose={() => setRegen(null)}>
          <Field label="Common name (CN)" value={regen} onChange={setRegen} width={420} autoFocus />
          <T size={12} color={C.warn}>The current certificate and private key are replaced.</T>
          <Row style={{ justifyContent: "flex-end" }}>
            <Btn label="Cancel" onClick={() => setRegen(null)} />
            <Btn label="Regenerate" kind="danger" disabled={!regen.trim()} onClick={() => { const cn = regen.trim(); setRegen(null); void act.run(() => rpc.regenerateServerCert(cn)).then((ok) => ok && setMsg(`Regenerated with CN=${cn}`)); }} testId="cert-regen-ok" />
          </Row>
        </Modal>
      ) : null}
      {importing ? (
        <ImportCertDialog
          onCancel={() => setImporting(false)}
          onImport={async (certB64, keyB64) => {
            const ok = await act.run(() => rpc.setServerCert({ Cert_bin: certB64, Key_bin: keyB64 }));
            if (ok) {
              setImporting(false);
              setMsg("Certificate and key imported");
            }
          }}
        />
      ) : null}
    </div>
  );
}

function ImportCertDialog(props: { onCancel: () => void; onImport: (cert: string, key: string) => void }) {
  const [certPath, setCertPath] = useState("");
  const [keyPath, setKeyPath] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const go = () => {
    try {
      const c = toDerBase64(readFileSync(certPath));
      if (!certSummary(c)) throw new Error("The certificate file is not a valid X.509 certificate (PEM or DER)");
      const k = toDerBase64(readFileSync(keyPath));
      props.onImport(c, k);
    } catch (e) {
      setErr(errorMessage(e));
    }
  };
  return (
    <Modal title="Import server certificate" onClose={props.onCancel} width={560}>
      <ErrorBar error={err} />
      <PathField label="Certificate file (PEM or DER)" value={certPath} onChange={setCertPath} width={520} />
      <PathField label="Private key file (unencrypted PEM or DER)" value={keyPath} onChange={setKeyPath} width={520} />
      <Row style={{ justifyContent: "flex-end" }}>
        <Btn label="Cancel" onClick={props.onCancel} />
        <Btn label="Import" kind="primary" disabled={!certPath || !keyPath} onClick={go} />
      </Row>
    </Modal>
  );
}

// ---------------------------------------------------------------- local bridge

export function BridgeTab(props: { session: Session }) {
  const { rpc } = props.session;
  const support = useLoad(() => rpc.getBridgeSupport(), [rpc]);
  const devs = useLoad(() => rpc.enumEthernet(), [rpc]);
  const bridges = useLoad(() => rpc.enumLocalBridge(), [rpc], 5000);
  const hubs = useLoad(() => rpc.enumHub(), [rpc]);
  const [sel, setSel] = useState<string | null>(null);
  const [hub, setHub] = useState("");
  const [dev, setDev] = useState("");
  const [tap, setTap] = useState(false);
  const [del, setDel] = useState<LocalBridge | null>(null);
  const act = useAction(bridges.reload);
  const key = (b: LocalBridge) => `${b.HubNameLB_str}/${b.DeviceName_str}`;
  const cur = bridges.data?.find((b) => key(b) === sel) ?? null;
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={bridges.error ?? act.error} onClose={() => act.setError(null)} />
      {support.data && !support.data.IsBridgeSupportedOs_bool ? <ErrorBar error="Local bridge is not supported on this server OS / build." /> : null}
      <Table
        columns={[
          { title: "Virtual Hub", width: 160, render: (b: LocalBridge) => b.HubNameLB_str },
          { title: "Network adapter / tap", width: 220, render: (b) => (b.TapMode_bool ? `tap_${b.DeviceName_str} (tap)` : b.DeviceName_str) },
          { title: "Status", width: 140, render: (b) => <Badge label={!b.Online_bool ? "Offline" : b.Active_bool ? "Operating" : "Error"} color={!b.Online_bool ? C.faint : b.Active_bool ? C.ok : C.err} /> },
        ]}
        rows={bridges.data ?? []}
        rowKey={key}
        selected={sel}
        onSelect={setSel}
        empty={bridges.loading ? "Loading..." : "No local bridges"}
        maxHeight={220}
      />
      <Toolbar>
        <Btn label="Delete bridge" kind="danger" disabled={!cur} onClick={() => cur && setDel(cur)} />
      </Toolbar>
      <Panel title="New local bridge">
        <Choice label="Virtual Hub" value={hub} options={(hubs.data ?? []).map((h) => ({ value: h.HubName_str, label: h.HubName_str }))} onChange={setHub} testIdPrefix="br-hub" />
        <Row gap={16}>
          <Check label="Bridge with a new tap device (Linux)" value={tap} onChange={setTap} />
        </Row>
        {tap ? (
          <Field label="Tap device name (max 11 chars; created as tap_<name>)" value={dev} onChange={(v) => setDev(v.slice(0, 11))} width={320} />
        ) : (
          <Choice label={`Physical network adapter${devs.data?.length === 0 ? " (none visible to the server)" : ""}`} value={dev} options={(devs.data ?? []).map((d) => ({ value: d.DeviceName_str, label: d.DeviceName_str }))} onChange={setDev} testIdPrefix="br-dev" />
        )}
        <T size={12} color={C.faint}>Bridging needs root on the server host and puts the adapter in promiscuous mode.</T>
        <Btn testId="br-create" label="Create local bridge" kind="primary" disabled={!hub || !dev} onClick={() => void act.run(() => rpc.addLocalBridge(dev, hub, tap)).then((ok) => ok && setDev(""))} />
      </Panel>
      {del ? <Confirm danger text={`Delete the local bridge ${del.HubNameLB_str} <-> ${del.DeviceName_str}?`} onNo={() => setDel(null)} onYes={() => { const d = del; setDel(null); void act.run(() => rpc.deleteLocalBridge(d.DeviceName_str, d.HubNameLB_str)); }} /> : null}
    </Col>
  );
}

// ---------------------------------------------------------------- clustering

const FARM_TYPES = [
  { value: 0, label: "Standalone server" },
  { value: 1, label: "Cluster controller" },
  { value: 2, label: "Cluster member" },
];

export function ClusterTab(props: { session: Session }) {
  const { rpc } = props.session;
  const cfg = useLoad(() => rpc.getFarmSetting(), [rpc]);
  const [f, setF] = useState<FarmSetting | null>(null);
  const [ports, setPorts] = useState("");
  const [memberPw, setMemberPw] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [ok, setOk] = useState<string | null>(null);
  const act = useAction(cfg.reload);
  useEffect(() => {
    if (cfg.data) {
      setF(cfg.data);
      setPorts(cfg.data.Ports_u32.join(", "));
    }
  }, [cfg.data]);
  const up = (p: Partial<FarmSetting>) => setF((x) => (x ? { ...x, ...p } : x));
  const apply = async () => {
    if (!f) return;
    const list = ports.split(/[,\s]+/).filter(Boolean).map(Number);
    if (list.some((p) => !Number.isInteger(p) || p < 1 || p > 65535)) return act.setError("Public ports: numbers 1-65535");
    if (f.ServerType_u32 === 2 && (!f.ControllerName_str || !f.ControllerPort_u32)) return act.setError("Controller host and port are required for a cluster member");
    const done = await act.run(() => rpc.setFarmSetting({ ...f, Ports_u32: list, MemberPasswordPlaintext_str: memberPw }));
    if (done) setOk("Applied. The server restarts its services; reconnect if this session drops.");
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={cfg.error ?? act.error} onClose={() => act.setError(null)} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <Panel title="Clustering configuration" style={{ flexGrow: 1, flexBasis: 0 }}>
          {!f ? (
            <T color={C.faint}>Loading...</T>
          ) : (
            <Col gap={10}>
              <Choice label="Server type" value={f.ServerType_u32} options={FARM_TYPES} onChange={(v) => up({ ServerType_u32: v })} testIdPrefix="farm-type" />
              {f.ServerType_u32 !== 0 ? (
                <>
                  <Row gap={12}>
                    <Field label="Public IP (blank / 0.0.0.0 = auto)" value={f.PublicIp_ip} onChange={(v) => up({ PublicIp_ip: v })} width={240} />
                    <Field label="Public ports" value={ports} onChange={setPorts} width={200} />
                  </Row>
                  <Field label="Weight (performance standard ratio)" value={String(f.Weight_u32)} onChange={(v) => up({ Weight_u32: Number(v.replace(/\D/g, "")) || 0 })} width={240} />
                </>
              ) : null}
              {f.ServerType_u32 === 1 ? <Check label="Controller only (do not accept VPN sessions)" value={f.ControllerOnly_bool} onChange={(v) => up({ ControllerOnly_bool: v })} /> : null}
              {f.ServerType_u32 === 2 ? (
                <>
                  <Row gap={12}>
                    <Field label="Controller host" value={f.ControllerName_str} onChange={(v) => up({ ControllerName_str: v })} width={260} />
                    <Field label="Controller port" value={String(f.ControllerPort_u32 || "")} onChange={(v) => up({ ControllerPort_u32: Number(v.replace(/\D/g, "")) || 0 })} width={120} />
                  </Row>
                  <Field label="Controller admin password" value={memberPw} onChange={setMemberPw} secret width={392} />
                </>
              ) : null}
              <Btn label="Apply" kind="primary" onClick={() => setConfirm(true)} testId="farm-apply" />
              <Note ok={ok} />
            </Col>
          )}
        </Panel>
        {cfg.data?.ServerType_u32 === 1 ? <FarmMembers session={props.session} /> : null}
        {cfg.data?.ServerType_u32 === 2 ? <FarmConnection session={props.session} /> : null}
      </Row>
      {confirm ? <Confirm danger text="Changing the clustering configuration restarts the VPN server services and disconnects every session. Continue?" onNo={() => setConfirm(false)} onYes={() => { setConfirm(false); void apply(); }} /> : null}
    </div>
  );
}

function FarmMembers(props: { session: Session }) {
  const { rpc } = props.session;
  const list = useLoad(() => rpc.enumFarmMember(), [rpc], 5000);
  const [sel, setSel] = useState<string | null>(null);
  const info = useLoad(() => (sel ? rpc.getFarmInfo(Number(sel)) : Promise.resolve(null)), [rpc, sel]);
  return (
    <Panel title="Cluster members" style={{ flexGrow: 1, flexBasis: 0, minHeight: 260 }}>
      <ErrorBar error={list.error} />
      <Table
        columns={[
          { title: "Type", width: 90, render: (m: FarmMember) => (m.Controller_bool ? "Controller" : "Member") },
          { title: "Host", width: 160, render: (m) => `${m.Hostname_str} (${m.Ip_ip})` },
          { title: "Sessions", width: 70, render: (m) => m.NumSessions_u32 },
          { title: "Hubs", width: 50, render: (m) => m.NumHubs_u32 },
          { title: "Since", width: 150, render: (m) => dateTime(m.ConnectedTime_dt) },
        ]}
        rows={list.data ?? []}
        rowKey={(m) => String(m.Id_u32)}
        selected={sel}
        onSelect={setSel}
        empty="No members"
        maxHeight={180}
      />
      {info.data ? <T size={12} color={C.muted}>Hubs: {info.data.HubsList.map((h) => h.HubName_str + (h.DynamicHub_bool ? " (dynamic)" : "")).join(", ") || "-"} · ports {info.data.Ports_u32.join(", ")} · weight {info.data.Weight_u32}</T> : null}
    </Panel>
  );
}

function FarmConnection(props: { session: Session }) {
  const { rpc } = props.session;
  const st = useLoad(() => rpc.getFarmConnectionStatus(), [rpc], 3000);
  const s = st.data;
  return (
    <Panel title="Connection to the cluster controller" style={{ flexGrow: 1, flexBasis: 0 }}>
      <ErrorBar error={st.error} />
      {s ? (
        <KV
          labelWidth={150}
          items={[
            ["Controller", `${s.Ip_ip}:${s.Port_u32}`],
            ["Status", <Badge label={s.Online_bool ? "Connected" : `Not connected (error ${s.LastError_u32})`} color={s.Online_bool ? C.ok : C.warn} />],
            ["Started", dateTime(s.StartedTime_dt)],
            ["Connected since", dateTime(s.CurrentConnectedTime_dt)],
            ["Attempts / ok / failed", `${s.NumTry_u32} / ${s.NumConnected_u32} / ${s.NumFailed_u32}`],
          ]}
        />
      ) : null}
    </Panel>
  );
}
