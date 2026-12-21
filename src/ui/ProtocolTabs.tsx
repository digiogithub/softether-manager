// IPsec / L2TP / EtherIP and OpenVPN / SSTP settings, mirroring vpnsmgr's
// "IPsec / L2TP Setting" and "OpenVPN / MS-SSTP Setting" dialogs.

import { useEffect, useState } from "react";
import { errorMessage } from "../api/client.ts";
import type { EtherIpId, IPsecServices, OpenVpnSstpConfig } from "../api/types.ts";
import { downloadsDir, saveBinary } from "../files.ts";
import type { Session } from "./ConnectScreen.tsx";
import { useAction, useLoad } from "./hooks.ts";
import { Btn, C, Check, Choice, Col, Confirm, ErrorBar, Field, Modal, Note, Panel, Row, T, Table, Toolbar } from "./kit.tsx";

export function IPsecTab(props: { session: Session }) {
  const { rpc } = props.session;
  const cfg = useLoad(() => rpc.getIPsecServices(), [rpc]);
  const hubs = useLoad(() => rpc.enumHub(), [rpc]);
  const [f, setF] = useState<IPsecServices | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const act = useAction(cfg.reload);
  useEffect(() => {
    if (cfg.data) setF(cfg.data);
  }, [cfg.data]);
  const up = (p: Partial<IPsecServices>) => {
    setOk(null);
    setF((x) => (x ? { ...x, ...p } : x));
  };
  const dirty = !!f && !!cfg.data && JSON.stringify(f) !== JSON.stringify(cfg.data);
  const save = async () => {
    if (!f) return;
    if ((f.L2TP_IPsec_bool || f.EtherIP_IPsec_bool) && !f.IPsec_Secret_str) return act.setError("The IPsec pre-shared key is required when IPsec is enabled");
    if (await act.run(() => rpc.setIPsecServices(f))) setOk("Saved. The server applied the IPsec / L2TP settings.");
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={cfg.error ?? act.error} onClose={() => act.setError(null)} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <Panel title="IPsec / L2TP / EtherIP" style={{ flexGrow: 1, flexBasis: 0 }}>
          {!f ? (
            <T color={C.faint}>Loading...</T>
          ) : (
            <Col gap={10}>
              <T size={12} color={C.muted}>Enabling these makes the server listen on UDP 500, 4500 and 1701 on all interfaces.</T>
              <Check label="Enable L2TP over IPsec server (iPhone, Android, Windows, macOS built-in clients)" value={f.L2TP_IPsec_bool} onChange={(v) => up({ L2TP_IPsec_bool: v })} testId="ipsec-l2tp" />
              <Check label="Enable raw L2TP server (no encryption, special clients only)" value={f.L2TP_Raw_bool} onChange={(v) => up({ L2TP_Raw_bool: v })} testId="ipsec-l2tpraw" />
              <Check label="Enable EtherIP / L2TPv3 over IPsec server (site-to-site routers)" value={f.EtherIP_IPsec_bool} onChange={(v) => up({ EtherIP_IPsec_bool: v })} testId="ipsec-etherip" />
              <Field label="IPsec pre-shared key (up to 9 characters recommended for Android clients)" value={f.IPsec_Secret_str} onChange={(v) => up({ IPsec_Secret_str: v })} secret width={420} testId="ipsec-psk" />
              <Choice
                label="Default Virtual Hub for L2TP (used when the user name has no @hub suffix)"
                value={f.L2TP_DefaultHub_str}
                options={(hubs.data ?? []).map((h) => ({ value: h.HubName_str, label: h.HubName_str }))}
                onChange={(v) => up({ L2TP_DefaultHub_str: v })}
                testIdPrefix="ipsec-hub"
              />
              <Row>
                <Btn label="Save" kind="primary" disabled={!dirty || act.busy} onClick={() => void save()} testId="ipsec-save" />
                <Btn label="Revert" disabled={!dirty} onClick={() => cfg.data && setF(cfg.data)} />
              </Row>
              <Note ok={ok} />
            </Col>
          )}
        </Panel>
        <EtherIpPanel session={props.session} hubs={(hubs.data ?? []).map((h) => h.HubName_str)} />
      </Row>
    </div>
  );
}

function EtherIpPanel(props: { session: Session; hubs: string[] }) {
  const { rpc } = props.session;
  const list = useLoad(() => rpc.enumEtherIpId(), [rpc]);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState<EtherIpId | null>(null);
  const [del, setDel] = useState<string | null>(null);
  const act = useAction(list.reload);
  return (
    <Panel title="EtherIP / L2TPv3 client settings" style={{ flexGrow: 1, flexBasis: 0, minHeight: 260 }}>
      <ErrorBar error={list.error ?? act.error} onClose={() => act.setError(null)} />
      <T size={12} color={C.muted}>Maps an ISAKMP phase-1 ID sent by a router to a hub user.</T>
      <Table
        columns={[
          { title: "ISAKMP phase 1 ID", width: 170, render: (e: EtherIpId) => e.Id_str },
          { title: "Virtual Hub", width: 110, render: (e) => e.HubName_str },
          { title: "User", width: 110, render: (e) => e.UserName_str },
        ]}
        rows={list.data ?? []}
        rowKey={(e) => e.Id_str}
        selected={sel}
        onSelect={setSel}
        empty={list.loading ? "Loading..." : "No EtherIP / L2TPv3 clients"}
        maxHeight={180}
      />
      <Toolbar>
        <Btn label="Add" onClick={() => setAdding({ Id_str: "", HubName_str: props.hubs[0] ?? "", UserName_str: "", Password_str: "" })} />
        <Btn label="Delete" kind="danger" disabled={!sel} onClick={() => sel && setDel(sel)} />
      </Toolbar>
      {adding ? (
        <Modal title="Add EtherIP / L2TPv3 client" onClose={() => setAdding(null)}>
          <Field label="ISAKMP phase 1 ID" value={adding.Id_str} onChange={(v) => setAdding({ ...adding, Id_str: v })} width={420} autoFocus />
          <Choice label="Virtual Hub" value={adding.HubName_str} options={props.hubs.map((h) => ({ value: h, label: h }))} onChange={(v) => setAdding({ ...adding, HubName_str: v })} />
          <Field label="User name" value={adding.UserName_str} onChange={(v) => setAdding({ ...adding, UserName_str: v })} width={420} />
          <Field label="Password" value={adding.Password_str} onChange={(v) => setAdding({ ...adding, Password_str: v })} secret width={420} />
          <Row style={{ justifyContent: "flex-end" }}>
            <Btn label="Cancel" onClick={() => setAdding(null)} />
            <Btn label="OK" kind="primary" disabled={!adding.Id_str || !adding.HubName_str || !adding.UserName_str} onClick={() => void act.run(() => rpc.addEtherIpId(adding)).then((ok) => ok && setAdding(null))} />
          </Row>
        </Modal>
      ) : null}
      {del ? <Confirm danger text={`Delete EtherIP client "${del}"?`} onNo={() => setDel(null)} onYes={() => { const d = del; setDel(null); void act.run(() => rpc.deleteEtherIpId(d)); }} /> : null}
    </Panel>
  );
}

export function OpenVpnTab(props: { session: Session }) {
  const { rpc } = props.session;
  const cfg = useLoad(() => rpc.getOpenVpnSstpConfig(), [rpc]);
  const [f, setF] = useState<OpenVpnSstpConfig | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [zipMsg, setZipMsg] = useState<{ ok?: string; error?: string } | null>(null);
  const act = useAction(cfg.reload);
  useEffect(() => {
    if (cfg.data) setF(cfg.data);
  }, [cfg.data]);
  const up = (p: Partial<OpenVpnSstpConfig>) => {
    setOk(null);
    setF((x) => (x ? { ...x, ...p } : x));
  };
  const dirty = !!f && !!cfg.data && JSON.stringify(f) !== JSON.stringify(cfg.data);
  const portsValid = !f || f.OpenVPNPortList_str.split(/[,\s]+/).filter(Boolean).every((p) => /^\d+$/.test(p) && +p > 0 && +p < 65536);
  const save = async () => {
    if (!f) return;
    if (!portsValid) return act.setError("UDP ports: numbers 1-65535 separated by commas or spaces");
    if (await act.run(() => rpc.setOpenVpnSstpConfig(f))) setOk("Saved. OpenVPN / SSTP settings applied.");
  };
  const makeZip = async () => {
    setZipMsg(null);
    try {
      const z = await rpc.makeOpenVpnConfigFile();
      const path = saveBinary(downloadsDir(), z.fileName.split(/[\\/]/).pop() || "openvpn_config.zip", z.zip);
      setZipMsg({ ok: `Saved ${z.zip.length} bytes to ${path} (mode 0600)` });
    } catch (e) {
      setZipMsg({ error: errorMessage(e) });
    }
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={cfg.error ?? act.error} onClose={() => act.setError(null)} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <Panel title="OpenVPN / Microsoft SSTP" style={{ flexGrow: 1, flexBasis: 0 }}>
          {!f ? (
            <T color={C.faint}>Loading...</T>
          ) : (
            <Col gap={10}>
              <Check label="Enable OpenVPN clone server function" value={f.EnableOpenVPN_bool} onChange={(v) => up({ EnableOpenVPN_bool: v })} testId="ovpn-enable" />
              <Field label="UDP ports for OpenVPN (TCP uses every listener port)" value={f.OpenVPNPortList_str} onChange={(v) => up({ OpenVPNPortList_str: v })} width={420} testId="ovpn-ports" />
              <Check label="Enable MS-SSTP VPN clone server function (uses the HTTPS listeners)" value={f.EnableSSTP_bool} onChange={(v) => up({ EnableSSTP_bool: v })} testId="sstp-enable" />
              <Row>
                <Btn label="Save" kind="primary" disabled={!dirty || act.busy} onClick={() => void save()} testId="ovpn-save" />
                <Btn label="Revert" disabled={!dirty} onClick={() => cfg.data && setF(cfg.data)} />
              </Row>
              <Note ok={ok} />
            </Col>
          )}
        </Panel>
        <Panel title="OpenVPN client configuration" style={{ flexGrow: 1, flexBasis: 0 }}>
          <T size={12} color={C.muted}>
            Generates a ZIP with sample .ovpn files (L2 bridge and L3 routing) that embed this server's certificate. Clients log in with hub users (user@hub).
          </T>
          <Btn label="Generate sample config ZIP to ~/Downloads" onClick={() => void makeZip()} testId="ovpn-zip" />
          <Note ok={zipMsg?.ok} error={zipMsg?.error} />
        </Panel>
      </Row>
    </div>
  );
}
