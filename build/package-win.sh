#!/usr/bin/env bash
# Builds the Windows installer, signing it with whichever method has its secrets set.
# Order: Azure Trusted Signing, SSL.com eSigner, a classic certificate (CSC_LINK),
# SignPath (signs after packaging, in the workflow), otherwise unsigned.
# See docs/BUILD.md for the secrets each method needs.
#
# DRY_RUN=1 prints the chosen mode and electron-builder arguments without building.
set -euo pipefail

mode=none
args=(--win --publish never)

if [[ -n "${AZURE_CLIENT_SECRET:-}" ]]; then
  mode=azure
  for v in AZURE_TENANT_ID AZURE_CLIENT_ID AZURE_SIGN_ENDPOINT AZURE_SIGN_ACCOUNT AZURE_SIGN_PROFILE WIN_PUBLISHER_NAME; do
    [[ -n "${!v:-}" ]] || { echo "::error::Azure Trusted Signing: $v is empty"; exit 1; }
  done
  args+=(
    "-c.win.azureSignOptions.publisherName=$WIN_PUBLISHER_NAME"
    "-c.win.azureSignOptions.endpoint=$AZURE_SIGN_ENDPOINT"
    "-c.win.azureSignOptions.codeSigningAccountName=$AZURE_SIGN_ACCOUNT"
    "-c.win.azureSignOptions.certificateProfileName=$AZURE_SIGN_PROFILE"
  )
elif [[ -n "${ES_USERNAME:-}" ]]; then
  mode=esigner
  args+=("-c.win.signtoolOptions.sign=./build/sign-win.cjs" "-c.win.signtoolOptions.signingHashAlgorithms=sha256")
elif [[ -n "${CSC_LINK:-}" ]]; then
  mode=certificate # electron-builder picks up CSC_LINK / CSC_KEY_PASSWORD itself
elif [[ -n "${SIGNPATH_API_TOKEN:-}" ]]; then
  mode=signpath # the installer is sent to SignPath by the next workflow steps
fi

echo "Windows signing: $mode"
[[ -n "${GITHUB_OUTPUT:-}" ]] && echo "mode=$mode" >> "$GITHUB_OUTPUT"

if [[ "${DRY_RUN:-}" == 1 ]]; then
  printf '%s\n' "${args[@]}"
  exit 0
fi

if [[ "$mode" == esigner && -z "${CODESIGNTOOL_DIR:-}" ]]; then
  echo "::error::SSL.com eSigner: CODESIGNTOOL_DIR is empty (the workflow downloads CodeSignTool)"
  exit 1
fi

npx electron-builder "${args[@]}"
