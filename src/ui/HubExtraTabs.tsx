// Per-hub SecureNAT and authentication settings (RADIUS server, trusted CA
// certificates, certificate revocation list).

import { useEffect, useState } from "react";
import { readFileSync } from "node:fs";
import { errorMessage } from "../api/client.ts";
import { certSummary, serialHexToB64, toDerBase64 } from "../api/cert.ts";
import { bytes, dateTime } from "../api/format.ts";
import type { CaItem, CrlItem, DhcpEntry, HubRadius, NatEntry, SecureNatOption } from "../api/types.ts";
import type { Session } from "./ConnectScreen.tsx";
import { useAction, useLoad } from "./hooks.ts";
import { Badge, Btn, C, Check, Col, Confirm, ErrorBar, Field, Modal, Note, Panel, PathField, Row, T, Table, Tabs, Toolbar } from "./kit.tsx";

interface P {
  session: Session;
  hub: string;
}

// ---------------------------------------------------------------- SecureNAT

const NAT_PROTO: Record<number, string> = { 0: "TCP", 1: "UDP", 2: "DNS", 3: "ICMP" };

export function SecureNatTab({ session, hub }: P) {
  const rpc = session.rpc;
  const st = useLoad(() => rpc.getHubStatus(hub), [rpc, hub], 5000);
  const opt = useLoad(() => rpc.getSecureNatOption(hub), [rpc, hub]);
  const [f, setF] = useState<SecureNatOption | null>(null);
  const [sub, setSub] = useState("Settings");
  const [ok, setOk] = useState<string | null>(null);
  const act = useAction(() => {
    st.reload();
    opt.reload();
  });
  useEffect(() => {
    if (opt.data) setF(opt.data);
  }, [opt.data]);
  const up = (p: Partial<SecureNatOption>) => {
    setOk(null);
    setF((x) => (x ? { ...x, ...p } : x));
  };
  const enabled = !!st.data?.SecureNATEnabled_bool;
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/;
  const save = async () => {
    if (!f) return;
    const ips = [f.Ip_ip, f.Mask_ip, f.DhcpLeaseIPStart_ip, f.DhcpLeaseIPEnd_ip, f.DhcpSubnetMask_ip, f.DhcpGatewayAddress_ip, f.DhcpDnsServerAddress_ip];
    if (ips.some((x) => !ip.test(x))) return act.setError("Every address field must be a dotted IPv4 address");
    if (await act.run(() => rpc.setSecureNatOption(f))) setOk("SecureNAT settings saved");
  };
  return (
    <Col gap={10} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={st.error ?? opt.error ?? act.error} onClose={() => act.setError(null)} />
      <Row>
        <Badge label={enabled ? "SecureNAT enabled" : "SecureNAT disabled"} color={enabled ? C.ok : C.faint} />
        <Btn label="Enable SecureNAT" disabled={enabled} onClick={() => void act.run(() => rpc.enableSecureNat(hub))} testId="nat-enable" />
        <Btn label="Disable SecureNAT" disabled={!enabled} onClick={() => void act.run(() => rpc.disableSecureNat(hub))} testId="nat-disable" />
      </Row>
      <T size={12} color={C.faint}>SecureNAT = user-mode virtual NAT + DHCP server inside this hub. Do not enable it on a hub already bridged to a LAN with its own DHCP.</T>
      <Tabs tabs={["Settings", "NAT table", "DHCP table"]} active={sub} onChange={setSub} />
      {sub === "Settings" && f ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 10, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
          <Row gap={12} style={{ alignItems: "flex-start" }}>
            <Panel title="Virtual host" style={{ flexGrow: 1, flexBasis: 0 }}>
              <T size={12} color={C.muted}>MAC {Buffer.from(f.MacAddress_bin, "base64").toString("hex").replace(/(..)(?=.)/g, "$1-").toUpperCase()}</T>
              <Field label="IP address" value={f.Ip_ip} onChange={(v) => up({ Ip_ip: v })} width={220} testId="nat-ip" />
              <Field label="Subnet mask" value={f.Mask_ip} onChange={(v) => up({ Mask_ip: v })} width={220} />
              <Check label="Use virtual NAT" value={f.UseNat_bool} onChange={(v) => up({ UseNat_bool: v })} />
              <Row gap={8}>
                <Field label="MTU" value={String(f.Mtu_u32)} onChange={(v) => up({ Mtu_u32: Number(v.replace(/\D/g, "")) || 0 })} width={90} />
                <Field label="TCP timeout (s)" value={String(f.NatTcpTimeout_u32)} onChange={(v) => up({ NatTcpTimeout_u32: Number(v.replace(/\D/g, "")) || 0 })} width={110} />
                <Field label="UDP timeout (s)" value={String(f.NatUdpTimeout_u32)} onChange={(v) => up({ NatUdpTimeout_u32: Number(v.replace(/\D/g, "")) || 0 })} width={110} />
              </Row>
              <Check label="Save NAT and DHCP logs" value={f.SaveLog_bool} onChange={(v) => up({ SaveLog_bool: v })} />
            </Panel>
            <Panel title="Virtual DHCP server" style={{ flexGrow: 1, flexBasis: 0 }}>
              <Check label="Use virtual DHCP server" value={f.UseDhcp_bool} onChange={(v) => up({ UseDhcp_bool: v })} />
              <Row gap={8}>
                <Field label="Lease range start" value={f.DhcpLeaseIPStart_ip} onChange={(v) => up({ DhcpLeaseIPStart_ip: v })} width={160} />
                <Field label="Lease range end" value={f.DhcpLeaseIPEnd_ip} onChange={(v) => up({ DhcpLeaseIPEnd_ip: v })} width={160} />
              </Row>
              <Row gap={8}>
                <Field label="Subnet mask" value={f.DhcpSubnetMask_ip} onChange={(v) => up({ DhcpSubnetMask_ip: v })} width={160} />
                <Field label="Lease time (s)" value={String(f.DhcpExpireTimeSpan_u32)} onChange={(v) => up({ DhcpExpireTimeSpan_u32: Number(v.replace(/\D/g, "")) || 0 })} width={160} />
              </Row>
              <Row gap={8}>
                <Field label="Default gateway" value={f.DhcpGatewayAddress_ip} onChange={(v) => up({ DhcpGatewayAddress_ip: v })} width={160} />
                <Field label="DNS 1" value={f.DhcpDnsServerAddress_ip} onChange={(v) => up({ DhcpDnsServerAddress_ip: v })} width={160} />
              </Row>
              <Row gap={8}>
                <Field label="DNS 2" value={f.DhcpDnsServerAddress2_ip} onChange={(v) => up({ DhcpDnsServerAddress2_ip: v })} width={160} />
                <Field label="Domain name" value={f.DhcpDomainName_str} onChange={(v) => up({ DhcpDomainName_str: v })} width={160} />
              </Row>
              <Check label="Push static routes (DHCP option 121)" value={f.ApplyDhcpPushRoutes_bool} onChange={(v) => up({ ApplyDhcpPushRoutes_bool: v })} />
              {f.ApplyDhcpPushRoutes_bool ? <Field label="Routes: network/mask/gateway, comma separated" value={f.DhcpPushRoutes_str} onChange={(v) => up({ DhcpPushRoutes_str: v })} width={330} /> : null}
            </Panel>
          </Row>
          <Row>
            <Btn label="Save SecureNAT settings" kind="primary" onClick={() => void save()} testId="nat-save" />
            <Btn label="Revert" onClick={() => opt.data && setF(opt.data)} />
            <Note ok={ok} />
          </Row>
        </div>
      ) : null}
      {sub === "NAT table" ? <NatTable session={session} hub={hub} /> : null}
      {sub === "DHCP table" ? <DhcpTable session={session} hub={hub} /> : null}
    </Col>
  );
}

function NatTable({ session, hub }: P) {
  const t = useLoad(() => session.rpc.enumNat(hub), [session.rpc, hub], 5000);
  return (
    <Col gap={6} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={t.error} />
      <Table<NatEntry>
        columns={[
          { title: "ID", width: 50, render: (n) => n.Id_u32 },
          { title: "Proto", width: 60, render: (n) => NAT_PROTO[n.Protocol_u32] ?? String(n.Protocol_u32) },
          { title: "Source", width: 190, render: (n) => `${n.SrcHost_str || n.SrcIp_ip}:${n.SrcPort_u32}` },
          { title: "Destination", width: 220, render: (n) => `${n.DestHost_str || n.DestIp_ip}:${n.DestPort_u32}` },
          { title: "Created", width: 150, render: (n) => dateTime(n.CreatedTime_dt) },
          { title: "Sent / Recv", width: 150, render: (n) => `${bytes(n.SendSize_u64)} / ${bytes(n.RecvSize_u64)}` },
        ]}
        rows={t.data ?? []}
        rowKey={(n) => String(n.Id_u32)}
        empty={t.loading ? "Loading..." : "No NAT sessions (SecureNAT disabled or idle)"}
      />
    </Col>
  );
}

function DhcpTable({ session, hub }: P) {
  const t = useLoad(() => session.rpc.enumDhcp(hub), [session.rpc, hub], 5000);
  const mac = (b: string) => Buffer.from(b, "base64").toString("hex").replace(/(..)(?=.)/g, "$1-").toUpperCase();
  return (
    <Col gap={6} style={{ flexGrow: 1, minHeight: 0 }}>
      <ErrorBar error={t.error} />
      <Table<DhcpEntry>
        columns={[
          { title: "ID", width: 50, render: (d) => d.Id_u32 },
          { title: "IP address", width: 140, render: (d) => d.IpAddress_ip },
          { title: "MAC address", width: 160, render: (d) => mac(d.MacAddress_bin) },
          { title: "Host name", width: 160, render: (d) => d.Hostname_str },
          { title: "Leased", width: 150, render: (d) => dateTime(d.LeasedTime_dt) },
          { title: "Expires", width: 150, render: (d) => dateTime(d.ExpireTime_dt) },
        ]}
        rows={t.data ?? []}
        rowKey={(d) => String(d.Id_u32)}
        empty={t.loading ? "Loading..." : "No DHCP leases"}
      />
    </Col>
  );
}

// ---------------------------------------------------------------- authentication

export function AuthTab({ session, hub }: P) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "scroll", flexGrow: 1, minHeight: 0 }}>
      <RadiusPanel session={session} hub={hub} />
      <Row gap={12} style={{ alignItems: "flex-start" }}>
        <CaPanel session={session} hub={hub} />
        <CrlPanel session={session} hub={hub} />
      </Row>
    </div>
  );
}

function RadiusPanel({ session, hub }: P) {
  const rpc = session.rpc;
  const cfg = useLoad(() => rpc.getHubRadius(hub), [rpc, hub]);
  const [f, setF] = useState<HubRadius | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const act = useAction(cfg.reload);
  useEffect(() => {
    if (cfg.data) setF(cfg.data);
  }, [cfg.data]);
  const up = (p: Partial<HubRadius>) => {
    setOk(null);
    setF((x) => (x ? { ...x, ...p } : x));
  };
  const save = async () => {
    if (!f) return;
    if (f.RadiusServerName_str && !f.RadiusSecret_str) return act.setError("Shared secret is required");
    if (await act.run(() => rpc.setHubRadius(f))) setOk(f.RadiusServerName_str ? "RADIUS server saved" : "RADIUS disabled");
  };
  return (
    <Panel title="RADIUS server (used by users with 'RADIUS' auth)">
      <ErrorBar error={cfg.error ?? act.error} onClose={() => act.setError(null)} />
      {f ? (
        <Col gap={8}>
          <Row gap={12}>
            <Field label="RADIUS server host(s), comma / semicolon separated; empty = disabled" value={f.RadiusServerName_str} onChange={(v) => up({ RadiusServerName_str: v })} width={420} testId="radius-host" />
            <Field label="Port" value={String(f.RadiusPort_u32)} onChange={(v) => up({ RadiusPort_u32: Number(v.replace(/\D/g, "")) || 0 })} width={90} />
          </Row>
          <Row gap={12}>
            <Field label="Shared secret" value={f.RadiusSecret_str} onChange={(v) => up({ RadiusSecret_str: v })} secret width={300} testId="radius-secret" />
            <Field label="Retry interval (ms)" value={String(f.RadiusRetryInterval_u32)} onChange={(v) => up({ RadiusRetryInterval_u32: Number(v.replace(/\D/g, "")) || 0 })} width={150} />
          </Row>
          <Row>
            <Btn label="Save RADIUS settings" kind="primary" onClick={() => void save()} testId="radius-save" />
            <Note ok={ok} />
          </Row>
        </Col>
      ) : (
        <T color={C.faint}>Loading...</T>
      )}
    </Panel>
  );
}

function CaPanel({ session, hub }: P) {
  const rpc = session.rpc;
  const list = useLoad(() => rpc.enumCa(hub), [rpc, hub]);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState("");
  const [del, setDel] = useState<number | null>(null);
  const act = useAction(list.reload);
  const add = async () => {
    try {
      const der = toDerBase64(readFileSync(path));
      if (!certSummary(der)) throw new Error("Not a valid X.509 certificate (PEM or DER)");
      if (await act.run(() => rpc.addCa(hub, der))) {
        setAdding(false);
        setPath("");
      }
    } catch (e) {
      act.setError(errorMessage(e));
    }
  };
  return (
    <Panel title="Trusted CA certificates (for 'signed certificate' users)" style={{ flexGrow: 1, flexBasis: 0, minHeight: 240 }}>
      <ErrorBar error={list.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<CaItem>
        columns={[
          { title: "Subject", width: 200, render: (c) => c.SubjectName_utf },
          { title: "Issuer", width: 140, render: (c) => c.IssuerName_utf },
          { title: "Expires", width: 140, render: (c) => dateTime(c.Expires_dt) },
        ]}
        rows={list.data ?? []}
        rowKey={(c) => String(c.Key_u32)}
        selected={sel}
        onSelect={setSel}
        empty={list.loading ? "Loading..." : "No trusted CA certificates"}
        maxHeight={160}
      />
      <Toolbar>
        <Btn label="Add CA certificate" onClick={() => setAdding(true)} />
        <Btn label="Delete" kind="danger" disabled={!sel} onClick={() => sel && setDel(Number(sel))} />
      </Toolbar>
      {adding ? (
        <Modal title="Add trusted CA certificate" onClose={() => setAdding(false)} width={560}>
          <PathField label="CA certificate file (PEM or DER)" value={path} onChange={setPath} width={520} />
          <Row style={{ justifyContent: "flex-end" }}>
            <Btn label="Cancel" onClick={() => setAdding(false)} />
            <Btn label="Add" kind="primary" disabled={!path} onClick={() => void add()} />
          </Row>
        </Modal>
      ) : null}
      {del !== null ? <Confirm danger text="Delete this trusted CA certificate?" onNo={() => setDel(null)} onYes={() => { const k = del; setDel(null); void act.run(() => rpc.deleteCa(hub, k)); }} /> : null}
    </Panel>
  );
}

function CrlPanel({ session, hub }: P) {
  const rpc = session.rpc;
  const list = useLoad(() => rpc.enumCrl(hub), [rpc, hub]);
  const [sel, setSel] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [cn, setCn] = useState("");
  const [serial, setSerial] = useState("");
  const act = useAction(list.reload);
  return (
    <Panel title="Revoked certificates (CRL)" style={{ flexGrow: 1, flexBasis: 0, minHeight: 240 }}>
      <ErrorBar error={list.error ?? act.error} onClose={() => act.setError(null)} />
      <Table<CrlItem>
        columns={[{ title: "Revoked certificate", width: 360, render: (c) => c.CrlInfo_utf }]}
        rows={list.data ?? []}
        rowKey={(c) => String(c.Key_u32)}
        selected={sel}
        onSelect={setSel}
        empty={list.loading ? "Loading..." : "No revoked certificates"}
        maxHeight={160}
      />
      <Toolbar>
        <Btn label="Add" onClick={() => setAdding(true)} />
        <Btn label="Delete" kind="danger" disabled={!sel} onClick={() => sel && void act.run(() => rpc.delCrl(hub, Number(sel)))} />
      </Toolbar>
      {adding ? (
        <Modal title="Add revoked certificate" onClose={() => setAdding(false)}>
          <Field label="Common name (CN)" value={cn} onChange={setCn} width={420} autoFocus />
          <Field label="Serial number (hex, optional)" value={serial} onChange={setSerial} width={420} />
          <Row style={{ justifyContent: "flex-end" }}>
            <Btn label="Cancel" onClick={() => setAdding(false)} />
            <Btn
              label="Add"
              kind="primary"
              disabled={!cn && !serial}
              onClick={() => void act.run(() => rpc.addCrl({ HubName_str: hub, CommonName_utf: cn, ...(serial ? { Serial_bin: serialHexToB64(serial) } : {}) })).then((ok) => { if (ok) { setAdding(false); setCn(""); setSerial(""); } })}
            />
          </Row>
        </Modal>
      ) : null}
    </Panel>
  );
}
