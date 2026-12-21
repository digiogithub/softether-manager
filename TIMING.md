# Development timing

start: 2026-12-21T13:51:14+01:00
functional: 2026-12-21T14:02:10+01:00
  note: bun check clean, bun compile AOT binary (136 MB) built, smoke PASS for bun + AOT binary vs mock and a real locally built SoftEther 4.44 vpnserver (hub list painted ~245-290 ms after start).
finished: 2026-12-21T14:09:14+01:00

## Iteration 2

start: 2026-12-21T14:41:51+01:00
functional: 2026-12-21T14:57:08+01:00
  note: IPsec/L2TP/EtherIP + OpenVPN/SSTP read/change/verify (+ OpenVPN zip) through the UI via GPUIX automation; PASS for bun, AOT and AOT --trim binaries vs mock and vs the real 4.44 server inside an isolated netns.
finished: 2026-12-21T15:03:17+01:00
