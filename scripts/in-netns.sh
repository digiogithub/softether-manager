#!/bin/sh
# Run a command against a REAL vpnserver inside an isolated network namespace.
# Usage: unshare -rn sh scripts/in-netns.sh <server-dir> <command...>
# <server-dir> holds vpnserver, vpncmd, hamcore.se2, vpn_server.config (listener 15555)
# and admin.pw (mode 0600). Inside the namespace only loopback exists, so enabling
# IPsec / OpenVPN / SSTP / SecureNAT cannot expose anything. The script exports
# SE_REAL_PORT / SE_REAL_PASSWORD / SE_REAL_ALLOW_PROTOCOLS=1 for the command,
# disables the protocols again afterwards and stops the server.
D=$1; shift
ip link set lo up
cd "$D" && ./vpnserver start >/dev/null && cd - >/dev/null
for i in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; ss -tln | grep -q ':15555 ' && break; done
export SE_REAL_PORT=15555 SE_REAL_PASSWORD="$(cat "$D/admin.pw")" SE_REAL_ALLOW_PROTOCOLS=1
"$@"; rc=$?
A="$D/vpncmd localhost:15555 /SERVER /PASSWORD:$SE_REAL_PASSWORD /CMD"
$A IPsecEnable /L2TP:no /L2TPRAW:no /ETHERIP:no /PSK:notused1 /DEFAULTHUB:DEFAULT >/dev/null
$A OpenVpnEnable no /PORTS:1194 >/dev/null
$A SstpEnable no >/dev/null
echo "--- sockets before stop (inside netns):"; ss -tulnp | grep vpnserver | awk '{print $1, $5}' | sort -u
cd "$D" && ./vpnserver stop >/dev/null
sleep 1
exit $rc
