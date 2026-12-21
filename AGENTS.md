# AGENTS.md

Linux port of SoftEther "VPN Server Manager" (vpnsmgr). Bun 1.5 + GPUIX 0.11 (React on
GPUI), compiled AOT with `bun compile`.

## Layout

- `src/api/types.ts` – JSON-RPC payload types (names follow `vpnserver_api_doc.html`;
  key suffix = wire type: `_u32 _u64 _str _utf _bool _dt _ip _bin`).
- `src/api/client.ts` – `VpnServerRpc` typed client, no UI deps. Errors: `VpnRpcError`
  (server error object, `.code`), `VpnTransportError` (network / TLS / HTTP, `.isAuthError`).
- `src/api/format.ts` – display helpers and enum labels.
- `src/profiles.ts` – connection profiles (JSON 0600, optional `secret-tool` keyring).
- `src/ui/kit.tsx` – UI primitives (T, Btn, Field incl. masked password, Table, Tabs,
  Modal, Confirm...). `src/ui/hooks.ts` – `useLoad` (load/poll), `useAction`.
- `src/ui/ConnectScreen.tsx`, `ServerScreen.tsx`, `HubScreen.tsx` – the three windows.
- `src/main.tsx` – entry, smoke mode. `src/e2e.ts` – in-process UI E2E (GPUIX automation).
- `mock/server.ts` – stateful mock JSON-RPC server (HTTP or self-signed HTTPS).
- `test/client.test.ts` – unit tests vs the mock; `test/integration.test.ts` – vs a real
  server, skipped unless `SE_REAL_PORT`/`SE_REAL_PASSWORD` are set.
- `scripts/smoke.ts` – GUI smoke across `bun` and `dist/*` binaries.

## Commands

```sh
bun install
bun check            # type check (bun compile also type-checks and fails on TS errors)
bun test
bun run build        # dist/softether-manager ; build:trim -> dist/softether-manager-trim
bun run smoke        # needs a graphical session
bun run mock
```

## Conventions

- English in code, comments, docs. Every `<text>` must set `style.color` (use `T`).
  `T` joins primitive children into one string: GPUIX lays out each JSX child of
  `<text>` as its own block, so `"a {b} c"` would otherwise break into lines.
- GPUIX `<input>` has no password type: `Field secret` draws transparent text with a
  bullet overlay.
- Interactive elements that tests click get a `testId`; table rows are `row-<key>`.
- API changes: add the type in `types.ts`, the method in `client.ts`, the mock handler
  in `mock/server.ts`, and a test.
- SoftEther `SetUser` replaces the whole record and zeroes the password hash when no
  password is sent: use `rpc.updateUser()` for edits (it resends the hashes).
- Dates of 1970 mean "never" (`dateTime()` renders `-`).

## Safety rules

- Never commit real server passwords, exported configs, or `profiles.json`.
- Integration tests create and delete only hubs named `ZZ_IT_*`; E2E only `E2E*` hubs.
- Do not add UI that changes DDNS / VPN Azure / NAT traversal without an explicit
  confirmation: those make the server contact SoftEther cloud services.
- A local test server, if used, must listen on a high port only, with DDNS, Azure,
  NAT-T, keep-alive, OpenVPN/SSTP/IPsec disabled before first network start.
