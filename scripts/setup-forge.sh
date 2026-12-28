#!/usr/bin/env bash
# Installs a portable Java 17 runtime and the pinned Forge release into .tools/
# (git-ignored) so Test > Forge works from `npm run dev` on macOS or Linux.
# Nothing is installed system-wide. Re-running skips finished steps.
set -euo pipefail

FORGE_VERSION="${FORGE_VERSION:-2.0.14}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TOOLS="$ROOT/.tools"
JRE_DIR="$TOOLS/jre-17"
FORGE_DIR="$TOOLS/forge-$FORGE_VERSION"
mkdir -p "$TOOLS"

case "$(uname -s)" in
  Darwin) os=mac ;;
  Linux) os=linux ;;
  *) echo "Unsupported OS: $(uname -s). On Windows, install Java 17 and Forge yourself and use npm run simulate (see README)." >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=aarch64 ;;
  x86_64|amd64) arch=x64 ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac

if [ ! -d "$JRE_DIR" ]; then
  echo "Downloading Temurin Java 17 JRE ($os/$arch)…"
  tmp="$(mktemp -d)"
  curl -fL --retry 3 -o "$tmp/jre.tar.gz" \
    "https://api.adoptium.net/v3/binary/latest/17/ga/$os/$arch/jre/hotspot/normal/eclipse"
  mkdir -p "$JRE_DIR"
  tar -xzf "$tmp/jre.tar.gz" -C "$JRE_DIR" --strip-components=1
  rm -rf "$tmp"
fi
JAVA="$JRE_DIR/bin/java"
[ -x "$JAVA" ] || JAVA="$JRE_DIR/Contents/Home/bin/java"
"$JAVA" -version

JAR="$FORGE_DIR/forge-gui-desktop-$FORGE_VERSION-jar-with-dependencies.jar"
if [ ! -f "$JAR" ]; then
  echo "Downloading Forge $FORGE_VERSION (~300 MB)…"
  tmp="$(mktemp -d)"
  curl -fL --retry 3 -o "$tmp/forge.tar.bz2" \
    "https://github.com/Card-Forge/forge/releases/download/forge-$FORGE_VERSION/forge-installer-$FORGE_VERSION.tar.bz2"
  mkdir -p "$FORGE_DIR"
  tar -xjf "$tmp/forge.tar.bz2" -C "$FORGE_DIR"
  rm -rf "$tmp"
fi
[ -f "$JAR" ] || { echo "Forge jar not found at $JAR after extraction." >&2; exit 1; }

cat <<EOF

Forge is ready. \`npm run dev\` finds it automatically in .tools/.
To use a different install, set:
  FORGE_JAR="$JAR"
  FORGE_JAVA="$JAVA"
EOF
