// Entry point: SoftEther VPN Server Manager for Linux (Bun 1.5 + GPUIX).
//
// Smoke mode (SMOKE=1) connects with SE_HOST / SE_PORT / SE_PASSWORD /
// SE_HUB (hub admin mode) / SE_INSECURE=1 / SE_HTTP=1, waits until a frame
// with the Virtual Hub list is painted, prints SMOKE_OK {json} and exits 0.
// SMOKE_HOLD_MS keeps the window open that long before exiting (screenshots);
// SMOKE_OPEN_HUB=<name> opens that hub's management screen after loading.

import { useCallback, useEffect, useRef, useState } from "react";
import { render, useGpuixRequired } from "@gpuix/react";
import { errorMessage } from "./api/client.ts";
import type { HubItem } from "./api/types.ts";
import { newProfile, type Profile } from "./profiles.ts";
import { connect, ConnectScreen, type Session } from "./ui/ConnectScreen.tsx";
import { HubScreen } from "./ui/HubScreen.tsx";
import { C, T } from "./ui/kit.tsx";
import { ServerScreen } from "./ui/ServerScreen.tsx";

const SMOKE = process.env.SMOKE === "1";
const HOLD_MS = Number(process.env.SMOKE_HOLD_MS ?? 0);
const OPEN_HUB = process.env.SMOKE_OPEN_HUB;

type Renderer = ReturnType<typeof useGpuixRequired>;

function frames(r: Renderer): number {
  return r.getDebugFrameOverlayStats?.()?.frames ?? 0;
}

function smokeFail(msg: string): never {
  console.error(`SMOKE_FAIL ${msg}`);
  process.exit(1);
}

function smokeProfile(): { profile: Profile; password: string } {
  const p: Profile = {
    ...newProfile(),
    name: "smoke",
    host: process.env.SE_HOST ?? "127.0.0.1",
    port: Number(process.env.SE_PORT ?? 443),
    hubName: process.env.SE_HUB ?? "",
    insecure: process.env.SE_INSECURE === "1",
    protocol: process.env.SE_HTTP === "1" ? "http" : "https",
    savePassword: false,
  };
  return { profile: p, password: process.env.SE_PASSWORD ?? "" };
}

function App() {
  const renderer = useGpuixRequired();
  const [session, setSession] = useState<Session | null>(null);
  const [hub, setHub] = useState<string | null>(null);
  const [smokeErr, setSmokeErr] = useState<string | null>(null);
  const firstFrameMs = useRef<number | null>(null);
  const smokeDone = useRef(false);

  // First painted frame (any content).
  useEffect(() => {
    if (!SMOKE) return;
    const poll = () => {
      if (frames(renderer) >= 1) firstFrameMs.current = performance.now();
      else setTimeout(poll, 1);
    };
    poll();
  }, [renderer]);

  // Smoke: connect immediately from env.
  useEffect(() => {
    if (!SMOKE) return;
    const { profile, password } = smokeProfile();
    // Until the hub list is painted; the E2E scenario has its own timeouts.
    const t = setTimeout(() => {
      if (!smokeDone.current) smokeFail("timeout after 20s waiting for the hub list");
    }, 20000);
    connect(profile, password).then(
      (s) => setSession(s),
      (e) => {
        setSmokeErr(errorMessage(e));
        smokeFail(errorMessage(e));
      },
    );
    return () => clearTimeout(t);
  }, []);

  const onHubsLoaded = useCallback(
    (hubs: HubItem[]) => {
      if (!SMOKE || smokeDone.current || !session) return;
      smokeDone.current = true;
      const tLoaded = performance.now();
      const base = frames(renderer);
      const poll = () => {
        if (frames(renderer) > base) {
          const out = {
            hubs: hubs.length,
            hubNames: hubs.map((h) => h.HubName_str),
            serverVersion: session.info.ServerVersionString_str,
            serverProduct: session.info.ServerProductName_str,
            msToFirstFrame: Math.round(firstFrameMs.current ?? -1),
            msToHubListFrame: Math.round(performance.now()),
            msHubListLoadToPaint: Math.round(performance.now() - tLoaded),
            rssMB: +(process.memoryUsage().rss / 1048576).toFixed(1),
            runtime: typeof Bun !== "undefined" ? `bun ${Bun.version}` : "unknown",
          };
          console.log("SMOKE_OK " + JSON.stringify(out));
          if (process.env.SMOKE_E2E) {
            import("./e2e.ts")
              .then((m) => m.runE2E(renderer, session.rpc, process.env.SMOKE_E2E))
              .then(
                (steps) => {
                  console.log("E2E_OK " + JSON.stringify(steps));
                  setTimeout(() => process.exit(0), HOLD_MS);
                },
                (e) => smokeFail(`E2E: ${errorMessage(e)}`),
              );
            return;
          }
          if (OPEN_HUB) setHub(OPEN_HUB);
          setTimeout(() => process.exit(0), HOLD_MS);
        } else setTimeout(poll, 1);
      };
      poll();
    },
    [renderer, session],
  );

  let body;
  if (!session) {
    body = SMOKE ? (
      <div style={{ padding: 20 }}>
        <T color={smokeErr ? C.err : C.muted}>{smokeErr ?? "Connecting..."}</T>
      </div>
    ) : (
      <ConnectScreen
        onConnected={(s) => {
          setSession(s);
          if (s.rpc.isHubAdmin) setHub(s.profile.hubName);
        }}
      />
    );
  } else if (hub) {
    body = <HubScreen session={session} hub={hub} onBack={() => setHub(null)} initialTab={process.env.SMOKE_HUB_TAB} />;
  } else {
    body = (
      <ServerScreen
        session={session}
        onManageHub={setHub}
        onDisconnect={() => {
          setSession(null);
          setHub(null);
        }}
        onHubsLoaded={onHubsLoaded}
      />
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", width: "100%", height: "100%", backgroundColor: C.bg, position: "relative" }}>
      {body}
    </div>
  );
}

render(<App />, {
  title: "SoftEther VPN Server Manager",
  width: 1180,
  height: 760,
  debugFrameOverlay: SMOKE ? "minimal" : undefined,
});
