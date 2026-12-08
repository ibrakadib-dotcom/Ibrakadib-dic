import { describe, expect, it } from 'vitest'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const require = createRequire(import.meta.url)
const signer = require('../../build/sign-win.cjs')
const root = path.resolve(__dirname, '../..')

function dryRun(env: Record<string, string>): { out: string; code: number } {
  const clean = Object.fromEntries(
    Object.entries(process.env).filter(
      ([k]) => !/^(AZURE_|ES_|CSC_|SIGNPATH_|WIN_PUBLISHER|GITHUB_OUTPUT)/.test(k)
    )
  )
  try {
    const out = execFileSync('bash', ['build/package-win.sh'], {
      cwd: root,
      env: { ...clean, ...env, DRY_RUN: '1' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    return { out, code: 0 }
  } catch (e) {
    const err = e as { stdout: string; status: number }
    return { out: err.stdout, code: err.status }
  }
}

describe('Windows signing selection (build/package-win.sh)', () => {
  it('builds unsigned when no secrets are set', () => {
    const r = dryRun({})
    expect(r.code).toBe(0)
    expect(r.out).toContain('Windows signing: none')
    expect(r.out).not.toContain('-c.win')
  })

  it('uses Azure Trusted Signing first and needs all its settings', () => {
    expect(dryRun({ AZURE_CLIENT_SECRET: 's', ES_USERNAME: 'u' }).code).not.toBe(0)
    const r = dryRun({
      AZURE_CLIENT_SECRET: 's',
      AZURE_TENANT_ID: 't',
      AZURE_CLIENT_ID: 'c',
      AZURE_SIGN_ENDPOINT: 'https://weu.codesigning.azure.net',
      AZURE_SIGN_ACCOUNT: 'acct',
      AZURE_SIGN_PROFILE: 'prof',
      WIN_PUBLISHER_NAME: 'Name With Spaces',
      ES_USERNAME: 'u'
    })
    expect(r.out).toContain('Windows signing: azure')
    expect(r.out).toContain('-c.win.azureSignOptions.publisherName=Name With Spaces\n')
    expect(r.out).toContain('-c.win.azureSignOptions.certificateProfileName=prof')
  })

  it('picks eSigner, then a certificate file, then SignPath', () => {
    const es = dryRun({ ES_USERNAME: 'u', CSC_LINK: 'x', SIGNPATH_API_TOKEN: 't' })
    expect(es.out).toContain('Windows signing: esigner')
    expect(es.out).toContain('-c.win.signtoolOptions.sign=./build/sign-win.cjs')
    expect(es.out).toContain('signingHashAlgorithms=sha256')
    expect(dryRun({ CSC_LINK: 'x', SIGNPATH_API_TOKEN: 't' }).out).toContain('Windows signing: certificate')
    expect(dryRun({ SIGNPATH_API_TOKEN: 't' }).out).toContain('Windows signing: signpath')
  })
})

describe('eSigner signer (build/sign-win.cjs)', () => {
  const env = {
    ES_USERNAME: 'me',
    ES_PASSWORD: 'p&%^"x y',
    ES_CREDENTIAL_ID: 'cred',
    ES_TOTP_SECRET: 'totp',
    CODESIGNTOOL_DIR: '/x'
  }

  it('reports missing settings', () => {
    expect(signer.missing({})).toEqual([
      'ES_USERNAME',
      'ES_PASSWORD',
      'ES_CREDENTIAL_ID',
      'ES_TOTP_SECRET',
      'CODESIGNTOOL_DIR'
    ])
    expect(signer.missing(env)).toEqual([])
  })

  it('passes credentials and paths as separate arguments', () => {
    const args = signer.codeSignToolArgs('C:\\a b\\Setup.exe', 'C:\\out', env)
    expect(args[0]).toBe('sign')
    expect(args).toContain('-password=p&%^"x y')
    expect(args).toContain('-input_file_path=C:\\a b\\Setup.exe')
    expect(args).toContain('-output_dir_path=C:\\out')
  })

  it('runs the bundled Java directly when present, else the wrapper script', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cst-'))
    try {
      expect(signer.toolCommand({ CODESIGNTOOL_DIR: dir }, 'win32')).toEqual({
        cmd: path.join(dir, 'CodeSignTool.bat'),
        pre: [],
        shell: true
      })
      fs.mkdirSync(path.join(dir, 'jar'))
      fs.mkdirSync(path.join(dir, 'jdk-11.0.2', 'bin'), { recursive: true })
      fs.writeFileSync(path.join(dir, 'jar', 'code_sign_tool-1.3.2.jar'), '')
      fs.writeFileSync(path.join(dir, 'jdk-11.0.2', 'bin', 'java.exe'), '')
      const t = signer.toolCommand({ CODESIGNTOOL_DIR: dir }, 'win32')
      expect(t.shell).toBe(false)
      expect(t.cmd).toBe(path.join(dir, 'jdk-11.0.2', 'bin', 'java.exe'))
      expect(t.pre).toEqual(['-jar', path.join(dir, 'jar', 'code_sign_tool-1.3.2.jar')])
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
