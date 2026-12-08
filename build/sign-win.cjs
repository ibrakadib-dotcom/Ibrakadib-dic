// Custom Windows signer for electron-builder (win.signtoolOptions.sign).
// Used for SSL.com eSigner cloud signing through CodeSignTool, which works with
// certificates whose key lives in SSL.com's cloud (required for code signing since 2023).
//
// Environment (set from GitHub secrets, see docs/BUILD.md):
//   ES_USERNAME, ES_PASSWORD, ES_CREDENTIAL_ID, ES_TOTP_SECRET
//   CODESIGNTOOL_DIR  folder holding CodeSignTool.bat (Windows) or CodeSignTool.sh
'use strict'
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const REQUIRED = ['ES_USERNAME', 'ES_PASSWORD', 'ES_CREDENTIAL_ID', 'ES_TOTP_SECRET', 'CODESIGNTOOL_DIR']

function missing(env = process.env) {
  return REQUIRED.filter((k) => !env[k])
}

/** Arguments for CodeSignTool, signing `file` into `outDir`. */
function codeSignToolArgs(file, outDir, env = process.env) {
  return [
    'sign',
    `-username=${env.ES_USERNAME}`,
    `-password=${env.ES_PASSWORD}`,
    `-credential_id=${env.ES_CREDENTIAL_ID}`,
    `-totp_secret=${env.ES_TOTP_SECRET}`,
    `-input_file_path=${file}`,
    `-output_dir_path=${outDir}`
  ]
}

function findFile(dir, test, depth = 3) {
  if (depth < 0 || !fs.existsSync(dir)) return null
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name)
    if (e.isFile() && test(e.name, p)) return p
  }
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!e.isDirectory()) continue
    const hit = findFile(path.join(dir, e.name), test, depth - 1)
    if (hit) return hit
  }
  return null
}

/**
 * How to start CodeSignTool. Prefer its bundled Java + jar directly: no shell is
 * involved, so passwords with characters such as & % ^ " pass through intact.
 * Falls back to the wrapper script.
 */
function toolCommand(env = process.env, platform = process.platform) {
  const dir = env.CODESIGNTOOL_DIR
  const jar = findFile(path.join(dir, 'jar'), (n) => /^code_sign_tool.*\.jar$/i.test(n), 1)
  const javaName = platform === 'win32' ? 'java.exe' : 'java'
  const java = findFile(dir, (n, p) => n === javaName && path.basename(path.dirname(p)) === 'bin', 3)
  if (jar && java) return { cmd: java, pre: ['-jar', jar], shell: false }
  const script = path.join(dir, platform === 'win32' ? 'CodeSignTool.bat' : 'CodeSignTool.sh')
  return { cmd: script, pre: [], shell: platform === 'win32' }
}

async function sign(configuration) {
  const file = configuration.path
  const lacking = missing()
  if (lacking.length) {
    // Fail loudly: this script is only enabled when signing was requested.
    throw new Error(`Code signing requested but these variables are empty: ${lacking.join(', ')}`)
  }
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'signed-'))
  const tool = toolCommand()
  console.log(`  • signing with SSL.com eSigner  file=${path.basename(file)}`)
  // Never echo the arguments: they hold the credentials.
  execFileSync(tool.cmd, [...tool.pre, ...codeSignToolArgs(file, outDir)], {
    cwd: process.env.CODESIGNTOOL_DIR, // CodeSignTool reads conf/ relative to here
    stdio: ['ignore', 'inherit', 'inherit'],
    shell: tool.shell
  })
  const signed = path.join(outDir, path.basename(file))
  if (!fs.existsSync(signed)) throw new Error(`CodeSignTool produced no signed file for ${file}`)
  fs.copyFileSync(signed, file)
  fs.rmSync(outDir, { recursive: true, force: true })
}

module.exports = sign
module.exports.default = sign
module.exports.missing = missing
module.exports.codeSignToolArgs = codeSignToolArgs
module.exports.toolCommand = toolCommand
