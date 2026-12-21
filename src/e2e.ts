// In-process UI end-to-end scenario driven through GPUIX automation
// (real GPUI hit testing, real clicks and keystrokes). Enabled with
// SMOKE=1 SMOKE_E2E=1. Creates and deletes a hub and a user via the UI.

import { connectTest, liveRendererAsTest, type LiveAutomationRenderer } from "@gpuix/react/automation";

export async function runE2E(renderer: unknown): Promise<Record<string, number>> {
  const app = await connectTest(liveRendererAsTest(renderer as LiveAutomationRenderer));
  const steps: Record<string, number> = {};
  const step = async (name: string, fn: () => Promise<unknown>) => {
    const t = performance.now();
    try {
      await fn();
    } catch (e) {
      const r = renderer as { getPaintedText?: () => string[] };
      throw new Error(`step ${name}: ${e instanceof Error ? e.message : e} | painted: ${(r.getPaintedText?.() ?? []).join(" | ").slice(0, 600)}`);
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
