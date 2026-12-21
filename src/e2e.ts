// In-process UI end-to-end scenario driven through GPUIX automation
// (real GPUI hit testing, real clicks and keystrokes). Enabled with
// SMOKE=1 SMOKE_E2E=1. Creates and deletes a hub and a user via the UI.

import { existsSync, readdirSync, statSync } from "node:fs";
import { connectTest, liveRendererAsTest, type LiveAutomationRenderer } from "@gpuix/react/automation";
import type { VpnServerRpc } from "./api/client.ts";
import { downloadsDir } from "./files.ts";

/**
 * Scenarios (SMOKE_E2E): "1" / "hubs" = hub + user lifecycle; "protocols" =
 * IPsec + OpenVPN settings through the UI (verified via the API, then
 * restored); "all" = both. Protocols on a real server require
 * SE_REAL_ALLOW_PROTOCOLS=1 (run it inside an isolated network namespace).
 */
export async function runE2E(renderer: unknown, rpc: VpnServerRpc, scenario = "1"): Promise<Record<string, number>> {
  const app = await connectTest(liveRendererAsTest(renderer as LiveAutomationRenderer));
  const steps: Record<string, number> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t = performance.now();
    try {
      await fn();
    } catch (e) {
      const texts = (await app.getByType("text").all().catch(() => [])).map((n) => n.text ?? (n.children ?? []).map((c) => c.text ?? "").join("")).filter(Boolean);
      throw new Error(`step ${name}: ${e instanceof Error ? e.message : e} | visible text: ${texts.join(" | ").slice(-700)}`);
    }
    steps[name] = Math.round(performance.now() - t);
  };
  const gone = async (testId: string, timeoutMs = 5000) => {
    const end = Date.now() + timeoutMs;
    while ((await app.getByTestId(testId).count()) > 0) {
      if (Date.now() > end) throw new Error(`${testId} still present`);
      await Bun.sleep(20);
    }
  };
  // A freshly mounted dialog needs a frame before its inputs accept focus/typing.
  const ready = async (testId: string) => {
    await app.getByTestId(testId).waitFor();
    await Bun.sleep(150);
  };
  // Typed text reaches React state through native onChange events: settle too.
  const fill = async (testId: string, text: string) => {
    await app.getByTestId(testId).fill(text);
    await Bun.sleep(150);
  };
  const wantHubs = scenario === "1" || scenario === "hubs" || scenario === "all";
  const wantProto = scenario === "protocols" || scenario === "all";
  const wantExtras = scenario === "extras" || scenario === "all";
  const isMock = rpc.params.protocol === "http";
  if (wantExtras && !isMock && process.env.SE_REAL_ALLOW_PROTOCOLS !== "1") {
    throw new Error("extras E2E against a real server needs SE_REAL_ALLOW_PROTOCOLS=1 (netns only)");
  }
  if (wantProto && rpc.params.protocol !== "http" && process.env.SE_REAL_ALLOW_PROTOCOLS !== "1") {
    throw new Error("protocol E2E against a real server needs SE_REAL_ALLOW_PROTOCOLS=1 (netns only)");
  }
  const until = async (what: string, cond: () => Promise<boolean>, timeoutMs = 20000) => {
    const end = Date.now() + timeoutMs;
    while (!(await cond())) {
      if (Date.now() > end) throw new Error(`timeout waiting for ${what}`);
      await Bun.sleep(50);
    }
  };
  const click = async (testId: string) => {
    await ready(testId);
    await app.getByTestId(testId).click();
    await Bun.sleep(120);
  };
  if (wantProto) {
    const ipsec0 = await rpc.getIPsecServices();
    const ovpn0 = await rpc.getOpenVpnSstpConfig();
    try {
      await step("ipsecEnableViaUi", async () => {
        await click("tab-IPsec / L2TP");
        await ready("ipsec-l2tp");
        if (!ipsec0.L2TP_IPsec_bool) await click("ipsec-l2tp");
        if (!ipsec0.EtherIP_IPsec_bool) await click("ipsec-etherip");
        await fill("ipsec-psk", "e2epsk1");
        await click("ipsec-save");
        await until("IPsec enabled on server", async () => {
          const c = await rpc.getIPsecServices();
          if (c.L2TP_IPsec_bool && c.EtherIP_IPsec_bool && c.IPsec_Secret_str !== "e2epsk1") throw new Error("PSK typed in the UI did not reach the server");
          return c.L2TP_IPsec_bool && c.EtherIP_IPsec_bool;
        });
      });
      await step("ipsecDisableViaUi", async () => {
        await click("ipsec-l2tp");
        await click("ipsec-etherip");
        await click("ipsec-save");
        await until("IPsec disabled on server", async () => {
          const c = await rpc.getIPsecServices();
          return !c.L2TP_IPsec_bool && !c.EtherIP_IPsec_bool;
        });
      });
      await step("openvpnEnableViaUi", async () => {
        await click("tab-OpenVPN / SSTP");
        await ready("ovpn-enable");
        if (!ovpn0.EnableOpenVPN_bool) await click("ovpn-enable");
        if (!ovpn0.EnableSSTP_bool) await click("sstp-enable");
        await click("ovpn-save");
        await until("OpenVPN + SSTP enabled on server", async () => {
          const c = await rpc.getOpenVpnSstpConfig();
          return c.EnableOpenVPN_bool && c.EnableSSTP_bool;
        });
      });
      await step("openvpnZipViaUi", async () => {
        const dir = downloadsDir();
        const before = existsSync(dir) ? new Set(readdirSync(dir)) : new Set<string>();
        await click("ovpn-zip");
        await until("zip saved", async () => existsSync(dir) && readdirSync(dir).some((f) => !before.has(f) && f.endsWith(".zip")));
        const f = readdirSync(dir).find((x) => !before.has(x) && x.endsWith(".zip"))!;
        const mode = statSync(`${dir}/${f}`).mode & 0o777;
        if (mode !== 0o600) throw new Error(`zip mode ${mode.toString(8)}`);
      });
      await step("openvpnDisableViaUi", async () => {
        await click("ovpn-enable");
        await click("sstp-enable");
        await click("ovpn-save");
        await until("OpenVPN + SSTP disabled on server", async () => {
          const c = await rpc.getOpenVpnSstpConfig();
          return !c.EnableOpenVPN_bool && !c.EnableSSTP_bool;
        });
      });
    } finally {
      // Always restore the original server settings, whatever the UI did.
      await rpc.setIPsecServices(ipsec0);
      await rpc.setOpenVpnSstpConfig(ovpn0);
    }
    if (wantHubs) {
      await click("tab-Virtual Hubs");
    }
  }
  if (wantExtras) {
    const cipher0 = await rpc.getServerCipher();
    const xhub = `E2EX${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    await rpc.createHub({ HubName_str: xhub, Online_bool: true });
    try {
      await step("cipherViaUi", async () => {
        await click("tab-Encryption & Cert");
        const target = cipher0 === "AES256-SHA" ? "AES128-SHA" : "AES256-SHA";
        await click(`cipher-${target}`);
        await click("cipher-save");
        await until("cipher changed", async () => (await rpc.getServerCipher()) === target);
      });
      await step("hubSecureNatViaUi", async () => {
        await click("tab-Virtual Hubs");
        await click(`row-${xhub}`);
        await click("manage-hub");
        await click("tab-SecureNAT");
        await click("nat-enable");
        await until("SecureNAT enabled", async () => (await rpc.getHubStatus(xhub)).SecureNATEnabled_bool);
        await ready("nat-ip");
        await fill("nat-ip", "10.88.0.1");
        await click("nat-save");
        await until("SecureNAT IP saved", async () => (await rpc.getSecureNatOption(xhub)).Ip_ip === "10.88.0.1");
        await click("nat-disable");
        await until("SecureNAT disabled", async () => !(await rpc.getHubStatus(xhub)).SecureNATEnabled_bool);
      });
      await step("hubRadiusViaUi", async () => {
        await click("tab-Authentication");
        await fill("radius-host", "127.0.0.1");
        await fill("radius-secret", "fake-e2e-secret");
        await click("radius-save");
        await until("RADIUS saved", async () => {
          const r = await rpc.getHubRadius(xhub);
          return r.RadiusServerName_str === "127.0.0.1" && r.RadiusSecret_str === "fake-e2e-secret";
        });
      });
      await step("radiusUserViaUi", async () => {
        await click("tab-Users");
        await click("user-new");
        await fill("user-name", "e2erad");
        await click("user-auth-4");
        await fill("user-radius-name", "e2erad@corp");
        await click("user-ok");
        await until("RADIUS user created", async () => {
          const u = await rpc.getUser(xhub, "e2erad").catch(() => null);
          return !!u && u.AuthType_u32 === 4 && u.RadiusUsername_utf === "e2erad@corp";
        });
        await click("hub-back");
      });
      if (isMock) {
        await step("bridgeViaUi(mock)", async () => {
          await click("tab-Local Bridge");
          await click(`br-hub-${xhub}`);
          await click("br-dev-eth0");
          await click("br-create");
          await until("bridge created", async () => (await rpc.enumLocalBridge()).some((b) => b.HubNameLB_str === xhub && b.DeviceName_str === "eth0"));
          await rpc.deleteLocalBridge("eth0", xhub);
        });
        await step("clusterViaUi(mock)", async () => {
          await click("tab-Clustering");
          await click("farm-type-1");
          await click("farm-apply");
          await click("confirm-ok");
          await until("controller mode", async () => (await rpc.getFarmSetting()).ServerType_u32 === 1);
          await rpc.setFarmSetting({ ServerType_u32: 0, NumPort_u32: 0, Ports_u32: [], PublicIp_ip: "0.0.0.0", ControllerName_str: "", ControllerPort_u32: 0, MemberPasswordPlaintext_str: "", Weight_u32: 100, ControllerOnly_bool: false });
        });
      }
    } finally {
      await rpc.setServerCipher(cipher0);
      await rpc.deleteHub(xhub);
    }
    await click("tab-Virtual Hubs");
  }
  if (!wantHubs) return steps;
  const hub = `E2E${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
  const user = `e2euser${Math.random().toString(36).slice(2, 6)}`;

  await step("createHub", async () => {
    await app.getByTestId("create-hub").click();
    await ready("hub-name");
    await fill("hub-name", hub);
    await app.getByTestId("hub-create-ok").click();
    await app.getByTestId(`row-${hub}`).waitFor({ timeoutMs: 5000 });
  });
  await step("openHubUsers", async () => {
    await app.getByTestId("manage-hub").click(); // newly created hub is selected
    await ready("tab-Users");
    await app.getByTestId("tab-Users").click();
    await app.getByTestId("user-new").waitFor();
  });
  await step("createUser", async () => {
    await app.getByTestId("user-new").click();
    await ready("user-name");
    await fill("user-name", user);
    await fill("user-password", "Pw-e2e-123");
    await fill("user-password2", "Pw-e2e-123");
    // E2E_PAUSE_MS: keep the filled dialog on screen (for screenshots).
    if (process.env.E2E_PAUSE_MS) await Bun.sleep(Number(process.env.E2E_PAUSE_MS));
    await app.getByTestId("user-ok").click();
    await app.getByTestId(`row-${user}`).waitFor({ timeoutMs: 5000 });
  });
  await step("backAndDeleteHub", async () => {
    await app.getByTestId("hub-back").click();
    await ready(`row-${hub}`);
    await app.getByTestId(`row-${hub}`).click();
    await Bun.sleep(100);
    await app.getByTestId("delete-hub").click();
    await ready("confirm-ok");
    await app.getByTestId("confirm-ok").click();
    await gone(`row-${hub}`);
  });
  return steps;
}
