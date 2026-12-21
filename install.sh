#!/bin/sh
# Installer for softether-manager (Linux x64).
#
#   curl -fsSL https://raw.githubusercontent.com/digiogithub/softether-manager/main/install.sh | sh
#
# Environment / flags:
#   VERSION=v0.1      install a specific release (default: latest)
#   PREFIX=/usr/local install prefix (default: ~/.local; /usr/local needs root)
#   --uninstall       remove the binary and the desktop launcher
#
# Installs:
#   $PREFIX/bin/softether-manager
#   $PREFIX/share/applications/softether-manager.desktop
set -eu

APP="softether-manager"
REPO="digiogithub/softether-manager"
PREFIX="${PREFIX:-$HOME/.local}"
BIN_DIR="$PREFIX/bin"
DESKTOP_DIR="$PREFIX/share/applications"
VERSION="${VERSION:-latest}"

say() { printf '%s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

uninstall() {
  rm -f "$BIN_DIR/$APP" "$DESKTOP_DIR/$APP.desktop"
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
  say "Removed $BIN_DIR/$APP and $DESKTOP_DIR/$APP.desktop"
}

for arg in "$@"; do
  case "$arg" in
    --uninstall) uninstall; exit 0 ;;
    -h|--help) sed -n '2,15p' "$0" 2>/dev/null || true; exit 0 ;;
    *) die "unknown argument: $arg" ;;
  esac
done

[ "$(uname -s)" = "Linux" ] || die "only Linux is supported"
case "$(uname -m)" in
  x86_64|amd64) ;;
  *) die "only x86_64 is supported (got $(uname -m))" ;;
esac
if ldd --version 2>&1 | grep -qi musl; then die "musl libc is not supported (glibc required)"; fi
for cmd in curl tar sha256sum; do
  command -v "$cmd" >/dev/null 2>&1 || die "$cmd is required"
done

if [ "$VERSION" = "latest" ]; then
  # Follow the /releases/latest redirect: no API token or rate limit involved.
  url=$(curl -fsSLI -o /dev/null -w '%{url_effective}' "https://github.com/$REPO/releases/latest") \
    || die "cannot reach GitHub"
  VERSION="${url##*/}"
  case "$VERSION" in v*) ;; *) die "no release found for $REPO" ;; esac
fi

ASSET="$APP-$VERSION-linux-x64.tar.gz"
BASE="https://github.com/$REPO/releases/download/$VERSION"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT INT TERM

say "Downloading $APP $VERSION ..."
curl -fL --progress-bar -o "$TMP/$ASSET" "$BASE/$ASSET" || die "download failed: $BASE/$ASSET"
curl -fsSL -o "$TMP/$ASSET.sha256" "$BASE/$ASSET.sha256" || die "checksum download failed"
(cd "$TMP" && sha256sum -c "$ASSET.sha256" >/dev/null) || die "checksum mismatch"

tar -xzf "$TMP/$ASSET" -C "$TMP"
SRC="$TMP/$APP-$VERSION-linux-x64"
[ -f "$SRC/$APP" ] || die "binary not found in archive"

mkdir -p "$BIN_DIR" "$DESKTOP_DIR"
install -m 0755 "$SRC/$APP" "$BIN_DIR/$APP"

if [ -f "$SRC/$APP.desktop" ]; then
  grep -v '^#' "$SRC/$APP.desktop" | sed "s|^Exec=.*|Exec=$BIN_DIR/$APP|" > "$DESKTOP_DIR/$APP.desktop"
  chmod 0644 "$DESKTOP_DIR/$APP.desktop"
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$DESKTOP_DIR" >/dev/null 2>&1 || true
fi

say "Installed $APP $VERSION"
say "  binary:   $BIN_DIR/$APP"
[ -f "$DESKTOP_DIR/$APP.desktop" ] && say "  launcher: $DESKTOP_DIR/$APP.desktop"
case ":$PATH:" in
  *":$BIN_DIR:"*) ;;
  *) say "Note: $BIN_DIR is not in your PATH. Add it, e.g.: export PATH=\"$BIN_DIR:\$PATH\"" ;;
esac
