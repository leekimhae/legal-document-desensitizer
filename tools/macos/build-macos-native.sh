#!/bin/bash
set -euo pipefail

[[ $(uname -s) == Darwin ]] || { echo "Requires macOS and Xcode Command Line Tools" >&2; exit 1; }
arch=$(uname -m)
if [[ $# == 2 && $1 == --arch ]]; then arch=$2; shift 2; fi
[[ $# == 0 ]] || { echo "Usage: bash $0 [--arch arm64|x86_64|universal]" >&2; exit 2; }
case "$arch" in
  arm64|x86_64) targets=("$arch") ;;
  universal) targets=(arm64 x86_64) ;;
  *) echo "Unsupported architecture: $arch" >&2; exit 2 ;;
esac

root=$(cd "$(dirname "$0")/../.." && pwd -P)
src="$root/desktop/native/macos"
out="$root/out/native/macos"
sdk=$(xcrun --sdk macosx --show-sdk-path)
mkdir -p "$out"
stage=$(mktemp -d "$out/.compile.XXXXXXXX")
trap 'rm -rf "$stage"' EXIT
for target in "${targets[@]}"; do
  mkdir "$stage/$target"
  xcrun --sdk macosx clang -O2 -Wall -Wextra -Werror -target "$target-apple-macosx13.0" \
    -isysroot "$sdk" "$src/Launcher.c" -o "$stage/$target/Launcher"
  for program in PathBroker SidecarHost SecretPrompt; do
    xcrun --sdk macosx swiftc -O -swift-version 5 -target "$target-apple-macosx13.0" \
      -sdk "$sdk" "$src/$program.swift" -o "$stage/$target/$program"
  done
done
mkdir "$stage/ready"
for program in Launcher PathBroker SidecarHost SecretPrompt; do
  binary="$stage/ready/$program"
  if [[ $arch == universal ]]; then
    xcrun lipo -create "$stage/arm64/$program" "$stage/x86_64/$program" -output "$binary"
  else
    cp "$stage/$arch/$program" "$binary"
  fi
done
# The same executable selects its worker by its installed basename.
cp "$stage/ready/SidecarHost" "$stage/ready/MineruHost"
for program in Launcher PathBroker SidecarHost MineruHost SecretPrompt; do
  binary="$stage/ready/$program"
  chmod 755 "$binary"
  [[ -x "$binary" ]]
  description=$(/usr/bin/file -b "$binary")
  [[ $description == *Mach-O* ]] || { echo "Invalid executable: $program" >&2; exit 1; }
  for target in "${targets[@]}"; do
    [[ $description == *"$target"* ]]
    xcrun lipo "$binary" -verify_arch "$target"
  done
  echo "$program  $description"
done
for program in Launcher PathBroker SidecarHost MineruHost SecretPrompt; do
  [[ ! -d "$out/$program" ]] || { echo "Unexpected directory: $out/$program" >&2; exit 1; }
done
for program in Launcher PathBroker SidecarHost MineruHost SecretPrompt; do
  mv -f "$stage/ready/$program" "$out/$program"
done
