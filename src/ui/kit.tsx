// Small UI kit on top of GPUIX host elements. Every <text> sets a color.

import type { ReactNode } from "react";
import { useGpuixRequired, type StyleDesc } from "@gpuix/react";

export const C = {
  bg: "#0f141b",
  panel: "#151c25",
  panel2: "#1b2430",
  border: "#2a3646",
  text: "#e6edf3",
  muted: "#93a1b3",
  faint: "#5d6b7c",
  accent: "#3b82f6",
  accentHover: "#2563eb",
  ok: "#22c55e",
  warn: "#f59e0b",
  err: "#ef4444",
  rowHover: "#1f2a38",
  rowSel: "#1e3a5f",
};

// GPUIX lays out each JSX child of <text> as its own run; join primitive
// children into one string so "a {b} c" stays on one line.
function flatten(children: ReactNode): ReactNode {
  if (Array.isArray(children) && children.every((c) => c === null || c === undefined || typeof c === "string" || typeof c === "number" || typeof c === "boolean")) {
    return children.filter((c) => c !== null && c !== undefined && typeof c !== "boolean").join("");
  }
  return children;
}

export function T(props: { children?: ReactNode; size?: number; color?: string; bold?: boolean; mono?: boolean; style?: StyleDesc }) {
  return (
    <text
      style={{
        color: props.color ?? C.text,
        fontSize: props.size ?? 13,
        fontWeight: props.bold ? 600 : 400,
        fontFamily: props.mono ? "monospace" : undefined,
        ...props.style,
      }}
    >
      {flatten(props.children)}
    </text>
  );
}

export function Btn(props: {
  label: string;
  onClick?: () => void;
  kind?: "primary" | "danger" | "normal" | "ghost";
  disabled?: boolean;
  small?: boolean;
  testId?: string;
}) {
  const kind = props.kind ?? "normal";
  const bg = kind === "primary" ? C.accent : kind === "danger" ? "#7f1d1d" : kind === "ghost" ? "transparent" : C.panel2;
  const hover = kind === "primary" ? C.accentHover : kind === "danger" ? "#991b1b" : C.rowHover;
  return (
    <div
      testId={props.testId}
      onClick={props.disabled ? undefined : () => props.onClick?.()}
      style={{
        paddingTop: props.small ? 3 : 6,
        paddingBottom: props.small ? 3 : 6,
        paddingLeft: props.small ? 8 : 12,
        paddingRight: props.small ? 8 : 12,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: kind === "ghost" ? "transparent" : C.border,
        backgroundColor: bg,
        opacity: props.disabled ? 0.45 : 1,
        cursor: props.disabled ? "default" : "pointer",
        hover: props.disabled ? undefined : { backgroundColor: hover },
        flexShrink: 0,
      }}
    >
      <T size={props.small ? 12 : 13} color={kind === "primary" || kind === "danger" ? "#ffffff" : C.text}>{props.label}</T>
    </div>
  );
}

const inputStyle: StyleDesc = {
  height: 30,
  paddingLeft: 8,
  paddingRight: 8,
  borderRadius: 6,
  borderWidth: 1,
  borderColor: C.border,
  backgroundColor: C.bg,
  color: C.text,
  fontSize: 13,
  focusVisible: { borderColor: C.accent },
};

const inputTheme = { bg: C.bg, text: C.text, caret: C.accent, border: C.border, accent: C.accent };

export function Field(props: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  secret?: boolean;
  width?: number;
  onSubmit?: () => void;
  autoFocus?: boolean;
  testId?: string;
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, width: props.width ?? 320 }}>
      <T size={12} color={C.muted}>{props.label}</T>
      {props.secret ? (
        <SecretInput {...props} />
      ) : (
        <input
          testId={props.testId}
          autoFocus={props.autoFocus}
          value={props.value}
          placeholder={props.placeholder}
          theme={inputTheme}
          onChange={(e) => props.onChange(e.value ?? "")}
          onSubmit={() => props.onSubmit?.()}
          style={inputStyle}
        />
      )}
    </div>
  );
}

// GPUIX <input> has no password mode: draw the real text transparent and
// overlay bullets. The caret stays visible.
function SecretInput(props: { value: string; onChange: (v: string) => void; placeholder?: string; onSubmit?: () => void; testId?: string }) {
  return (
    <div style={{ position: "relative", display: "flex", flexDirection: "column" }}>
      <input
        testId={props.testId}
        value={props.value}
        placeholder={props.placeholder}
        theme={{ ...inputTheme, text: "#00000000" }}
        onChange={(e) => props.onChange(e.value ?? "")}
        onSubmit={() => props.onSubmit?.()}
        style={{ ...inputStyle, color: "#00000000", selectionColor: "#00000000" }}
      />
      <div style={{ position: "absolute", left: 9, top: 7, pointerEvents: "none" }}>
        <T color={C.text}>{"•".repeat(Math.min(props.value.length, 40))}</T>
      </div>
    </div>
  );
}

export function Check(props: { label: string; value: boolean; onChange: (v: boolean) => void; testId?: string }) {
  return (
    <div
      testId={props.testId}
      onClick={() => props.onChange(!props.value)}
      style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8, cursor: "pointer" }}
    >
      <div
        style={{
          width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderColor: props.value ? C.accent : C.border,
          backgroundColor: props.value ? C.accent : C.bg, display: "flex", alignItems: "center", justifyContent: "center",
        }}
      >
        {props.value ? <T size={11} color="#ffffff">✓</T> : null}
      </div>
      <T>{props.label}</T>
    </div>
  );
}

export function Row(props: { children?: ReactNode; gap?: number; style?: StyleDesc }) {
  return <div style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: props.gap ?? 8, ...props.style }}>{props.children}</div>;
}

export function Col(props: { children?: ReactNode; gap?: number; style?: StyleDesc }) {
  return <div style={{ display: "flex", flexDirection: "column", gap: props.gap ?? 8, ...props.style }}>{props.children}</div>;
}

export function Panel(props: { title?: string; children?: ReactNode; style?: StyleDesc; right?: ReactNode }) {
  return (
    <div
      style={{
        display: "flex", flexDirection: "column", gap: 10, padding: 14, borderRadius: 8, borderWidth: 1,
        borderColor: C.border, backgroundColor: C.panel, ...props.style,
      }}
    >
      {props.title ? (
        <Row style={{ justifyContent: "space-between" }}>
          <T size={14} bold>{props.title}</T>
          {props.right}
        </Row>
      ) : null}
      {props.children}
    </div>
  );
}

export function Badge(props: { label: string; color: string }) {
  return (
    <div style={{ paddingLeft: 6, paddingRight: 6, paddingTop: 1, paddingBottom: 1, borderRadius: 4, backgroundColor: props.color + "33", borderWidth: 1, borderColor: props.color }}>
      <T size={11} color={props.color}>{props.label}</T>
    </div>
  );
}

export function KV(props: { items: [string, ReactNode][]; labelWidth?: number }) {
  return (
    <Col gap={5}>
      {props.items.map(([k, v]) => (
        <Row key={k} gap={10} style={{ alignItems: "flex-start" }}>
          <div style={{ width: props.labelWidth ?? 190, flexShrink: 0 }}>
            <T color={C.muted}>{k}</T>
          </div>
          {typeof v === "string" || typeof v === "number" ? <T>{String(v)}</T> : v}
        </Row>
      ))}
    </Col>
  );
}

export interface Column<R> {
  title: string;
  width: number;
  render: (row: R) => ReactNode;
}

/** Selectable table. Text cells are truncated with an ellipsis. */
export function Table<R>(props: {
  columns: Column<R>[];
  rows: R[];
  rowKey: (r: R) => string;
  selected?: string | null;
  onSelect?: (key: string) => void;
  onActivate?: (key: string) => void;
  empty?: string;
  maxHeight?: number;
}) {
  const cell = (w: number, child: ReactNode, k: string | number) => (
    <div key={k} style={{ width: w, flexShrink: 0, paddingRight: 8, overflow: "hidden" }}>
      {typeof child === "string" || typeof child === "number" ? (
        <text style={{ color: C.text, fontSize: 13, whiteSpace: "nowrap", textOverflow: "ellipsis" }}>{String(child)}</text>
      ) : child}
    </div>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", borderWidth: 1, borderColor: C.border, borderRadius: 6, overflow: "hidden", flexGrow: 1, minHeight: 0 }}>
      <div style={{ display: "flex", flexDirection: "row", paddingLeft: 10, paddingTop: 6, paddingBottom: 6, backgroundColor: C.panel2, borderBottomWidth: 1, borderColor: C.border }}>
        {props.columns.map((c, i) => cell(c.width, <T size={12} bold color={C.muted}>{c.title}</T>, i))}
      </div>
      <div style={{ display: "flex", flexDirection: "column", overflowY: "scroll", flexGrow: 1, minHeight: 0, maxHeight: props.maxHeight }}>
        {props.rows.length === 0 ? (
          <div style={{ padding: 12 }}>
            <T color={C.faint}>{props.empty ?? "No items"}</T>
          </div>
        ) : (
          props.rows.map((r) => {
            const k = props.rowKey(r);
            const sel = props.selected === k;
            return (
              <div
                key={k}
                testId={`row-${k}`}
                onClick={(e) => {
                  props.onSelect?.(k);
                  if ((e.clickCount ?? 1) >= 2) props.onActivate?.(k);
                }}
                style={{
                  display: "flex", flexDirection: "row", alignItems: "center", paddingLeft: 10, paddingTop: 5, paddingBottom: 5,
                  backgroundColor: sel ? C.rowSel : "transparent", hover: { backgroundColor: sel ? C.rowSel : C.rowHover }, cursor: "pointer",
                }}
              >
                {props.columns.map((c, i) => cell(c.width, c.render(r), i))}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function Tabs(props: { tabs: string[]; active: string; onChange: (t: string) => void }) {
  return (
    <Row gap={2} style={{ borderBottomWidth: 1, borderColor: C.border, flexWrap: "wrap" }}>
      {props.tabs.map((t) => {
        const on = t === props.active;
        return (
          <div
            key={t}
            testId={`tab-${t}`}
            onClick={() => props.onChange(t)}
            style={{
              paddingLeft: 12, paddingRight: 12, paddingTop: 7, paddingBottom: 7, cursor: "pointer",
              borderBottomWidth: 2, borderColor: on ? C.accent : "transparent", hover: { backgroundColor: C.rowHover },
            }}
          >
            <T color={on ? C.text : C.muted} bold={on}>{t}</T>
          </div>
        );
      })}
    </Row>
  );
}

/** Modal overlay (in-window). */
export function Modal(props: { title: string; children?: ReactNode; onClose: () => void; width?: number }) {
  return (
    <div
      style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "#000000aa",
        display: "flex", alignItems: "center", justifyContent: "center",
      }}
      onClick={() => undefined}
    >
      <div
        style={{
          width: props.width ?? 460, display: "flex", flexDirection: "column", gap: 14, padding: 18, borderRadius: 10,
          borderWidth: 1, borderColor: C.border, backgroundColor: C.panel,
        }}
        onKeyDown={(e) => {
          if (e.key === "escape") props.onClose();
        }}
      >
        <Row style={{ justifyContent: "space-between" }}>
          <T size={15} bold>{props.title}</T>
          <Btn label="✕" kind="ghost" small onClick={props.onClose} />
        </Row>
        {props.children}
      </div>
    </div>
  );
}

export function Confirm(props: { text: string; onYes: () => void; onNo: () => void; danger?: boolean }) {
  return (
    <Modal title="Confirm" onClose={props.onNo} width={420}>
      <T>{props.text}</T>
      <Row style={{ justifyContent: "flex-end" }}>
        <Btn label="Cancel" onClick={props.onNo} />
        <Btn label="OK" kind={props.danger ? "danger" : "primary"} onClick={props.onYes} testId="confirm-ok" />
      </Row>
    </Modal>
  );
}

export function ErrorBar(props: { error: string | null; onClose?: () => void }) {
  if (!props.error) return null;
  return (
    <Row style={{ padding: 8, borderRadius: 6, backgroundColor: "#7f1d1d55", borderWidth: 1, borderColor: C.err, justifyContent: "space-between" }}>
      <T color="#fecaca" style={{ flexShrink: 1 }}>{props.error}</T>
      {props.onClose ? <Btn label="✕" kind="ghost" small onClick={props.onClose} /> : null}
    </Row>
  );
}

export function Toolbar(props: { children?: ReactNode }) {
  return <Row gap={6} style={{ flexWrap: "wrap" }}>{props.children}</Row>;
}

/** Segmented single choice (replaces a combo box for small option sets). */
export function Choice<V extends string | number>(props: {
  label?: string;
  value: V;
  options: { value: V; label: string }[];
  onChange: (v: V) => void;
  testIdPrefix?: string;
}) {
  return (
    <Col gap={4}>
      {props.label ? <T size={12} color={C.muted}>{props.label}</T> : null}
      <Row gap={6} style={{ flexWrap: "wrap" }}>
        {props.options.map((o) => (
          <Btn
            key={String(o.value)}
            label={o.label}
            small
            kind={o.value === props.value ? "primary" : "normal"}
            onClick={() => props.onChange(o.value)}
            testId={props.testIdPrefix ? `${props.testIdPrefix}-${o.value}` : undefined}
          />
        ))}
      </Row>
    </Col>
  );
}

/** Path input with a native "Browse..." file picker (GPUI promptForPaths). */
export function PathField(props: { label: string; value: string; onChange: (v: string) => void; width?: number; testId?: string }) {
  const renderer = useGpuixRequired();
  const browse = async () => {
    const paths = await renderer.promptForPaths?.({ files: true, multiple: false, prompt: "Select" });
    if (paths?.[0]) props.onChange(paths[0]);
  };
  return (
    <Row gap={6} style={{ alignItems: "flex-end" }}>
      <Field label={props.label} value={props.value} onChange={props.onChange} width={(props.width ?? 420) - 90} testId={props.testId} />
      {renderer.promptForPaths ? <Btn label="Browse..." onClick={() => void browse()} /> : null}
    </Row>
  );
}

/** Short status line (ok / error) under a form. */
export function Note(props: { ok?: string | null; error?: string | null }) {
  if (props.error) return <ErrorBar error={props.error} />;
  if (props.ok) return <T size={12} color={C.ok}>{props.ok}</T>;
  return null;
}
