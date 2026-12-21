# SoftEther VPN Server Manager for Linux

A native Linux desktop port of SoftEther VPN's Windows-only **VPN Server Manager**
(`vpnsmgr.exe`). Written in TypeScript with [Bun 1.5](https://bun.com/blog/bun-v1.5)
and [GPUIX](https://gpuix.dev/) (React on Zed's GPU-rendered GPUI, no webview),
compiled ahead of time into a single native executable.

It talks to SoftEther VPN Server 4.30+ through the official **JSON-RPC admin API**
(`POST https://host:port/api/`), so it works against any reachable server or bridge
without the Windows binary RPC protocol.

> Unofficial project. Not affiliated with or endorsed by the SoftEther VPN Project or SoftEther Corporation.

## Install

Quick install of the latest release (Linux x64, glibc). Puts the binary in
`~/.local/bin` and a launcher in `~/.local/share/applications`:

```sh
curl -fsSL https://raw.githubusercontent.com/digiogithub/softether-manager/main/install.sh | sh
```

Options: `VERSION=v0.1` for a specific release, `PREFIX=/usr/local` (run with
`sudo sh`) for a system-wide install, and `sh -s -- --uninstall` to remove it:

```sh
curl -fsSL https://raw.githubusercontent.com/digiogithub/softether-manager/main/install.sh | sh -s -- --uninstall
```

Requirements: a Wayland or X11 session with a GPU (Vulkan). The binary is
self-contained (no Bun or Node needed).

### Build from source

Requires Bun >= 1.5.

```sh
bun install
bun run build            # dist/softether-manager (AOT native binary, ~136 MB)
bun run build:trim       # dist/softether-manager-trim (~119 MB)
```

## Usage

```sh
bun run dev              # run from source
./dist/softether-manager # run the AOT binary
```

1. **New Setting**: name, host, port (443 / 992 / 1194 / 5555), server admin or
   Virtual Hub admin mode (hub name), password, "Accept self-signed certificate"
   (SoftEther ships a self-signed cert by default).
2. **Connect** (or double-click a setting).
3. Manage Virtual Hubs, listeners, status, connections, config and logs; double-click a
   hub (or **Manage Virtual Hub**) for users, groups, sessions, cascades and access lists.

### Password storage (read this)

Profiles live in `~/.config/softether-manager/profiles.json` (`$XDG_CONFIG_HOME`
respected; override with `SE_MANAGER_CONFIG_DIR`), written with mode `0600`.
**If "Save password" is on, the admin password is stored there in plain text.**
If `secret-tool` (libsecret) is installed, the editor offers "Store password in desktop
keyring" instead. Turn "Save password" off to be asked on each connect.

### Mock server and tests

```sh
bun run mock             # mock JSON-RPC server, http://127.0.0.1:15556, password "mockpass"
bun test                 # unit tests (client, mock, profiles, formatting)
SE_REAL_PORT=15555 SE_REAL_PASSWORD=... bun test   # + integration tests vs a real server
bun run smoke            # GUI smoke: bun + dist binaries vs the mock
SMOKE_E2E=1 SE_REAL_PORT=15555 SE_REAL_PASSWORD=... bun run smoke  # + real server, + UI E2E

# Tests that ENABLE IPsec / OpenVPN / SSTP / SecureNAT on a real server: run the server
# and the tests inside an isolated network namespace (loopback only, no root needed):
SMOKE_E2E=all unshare -rn sh scripts/in-netns.sh /path/to/server-dir \
  sh -c 'bun test && bun scripts/smoke.ts'
```

Smoke mode on its own: `SMOKE=1 SE_HOST=... SE_PORT=... SE_PASSWORD=... SE_INSECURE=1
[SE_HUB=hub] [SE_HTTP=1] ./dist/softether-manager` prints
`SMOKE_OK {"hubs":..,"serverVersion":..,"msToFirstFrame":..}` once a frame showing the
hub list is painted, then exits 0. `SMOKE_E2E=1` then drives the UI through GPUIX
automation (create hub, create user with password, delete hub) and prints `E2E_OK`.
`SMOKE_E2E=protocols` changes IPsec / OpenVPN / SSTP through the UI, verifies each change
via the API and restores it; `SMOKE_E2E=extras` covers cipher, SecureNAT, RADIUS, RADIUS
users (plus local bridge and clustering on the mock); `SMOKE_E2E=all` runs everything.
Against a real server, `protocols` / `extras` refuse to run unless
`SE_REAL_ALLOW_PROTOCOLS=1` (set by `scripts/in-netns.sh`).

## Feature parity with Windows vpnsmgr

| vpnsmgr feature | Status |
|---|---|
| Connection settings list (new / edit / delete / connect) | Done |
| Server admin and Virtual Hub admin mode | Done |
| Self-signed cert handling | Done (explicit per-profile opt-in) |
| Password saving | Done (file 0600, optional keyring via secret-tool) |
| Virtual Hub list (online/offline, users, groups, sessions, MAC/IP, logins, traffic) | Done, refreshes every 5 s |
| Create / delete hub, set online / offline | Done |
| Hub properties (max sessions, no-enum, admin password change) | Not yet |
| Listener list: create / delete / start / stop | Done |
| Server status (uptime, hubs, sessions, TCP, traffic, memory) | Done, refreshes every 3 s |
| Server information (version, build, OS) | Done |
| TCP connection list / disconnect | Done |
| Edit config: view / export `vpn_server.config` | View + export done; import (SetConfig) not yet |
| Log file list | Done; log download (ReadLogFile) not yet |
| Dynamic DNS / VPN Azure | Status only (read-only on purpose) |
| Hub status (+ SecureNAT counters) | Done |
| Users: list / create / edit / delete, password and anonymous auth | Done (edit keeps the stored password hash) |
| Users: fixed-certificate, signed-certificate (CN / serial), RADIUS and NT domain auth | Done |
| Users: security policies, expiry | Not yet |
| Groups: list / create / delete | Done (edit + policies not yet) |
| Sessions: list / disconnect | Done (session detail dialog not yet) |
| Cascade connections: list / online / offline / delete | Done (create / edit not yet) |
| Access lists: list / delete | Done (add / edit not yet) |
| IPsec / L2TP / EtherIP: enable L2TP over IPsec, raw L2TP, EtherIP/L2TPv3, PSK, default hub | Done |
| EtherIP / L2TPv3 client ID list (add / delete) | Done |
| OpenVPN / MS-SSTP: enable, OpenVPN UDP ports | Done |
| OpenVPN sample client config ZIP (MakeOpenVpnConfigFile) saved to ~/Downloads (0600) | Done |
| Hub RADIUS server (host, port, secret, retry interval) | Done |
| Hub trusted CA certificates (list / add from PEM or DER / delete) | Done |
| Hub CRL (list / add by CN and serial / delete) | Done (other CRL fields not exposed) |
| Server certificate: view, export cert PEM, import cert + key, regenerate self-signed | Done (the private key is never exported) |
| TLS cipher selection | Done |
| SecureNAT: enable / disable, virtual host, NAT, DHCP (range, gateway, DNS, domain, push routes), log | Done |
| SecureNAT NAT and DHCP tables | Done (read-only) |
| Local bridge: device list, add (physical or tap) / delete, status | Done (verified against the mock only: bridging needs root) |
| Clustering: standalone / controller / member settings | Done (changes restart the server; verified fully against the mock) |
| Cluster member list + member info, controller connection status | Done |
| MAC / IP tables, L3 switch, hub log settings, admin options, hub message, syslog, server password change, VPN Azure / DDNS changes | Not yet |

## Layout

See [AGENTS.md](AGENTS.md). Licensed under Apache-2.0; see [NOTICE](NOTICE) for
SoftEther attribution.
