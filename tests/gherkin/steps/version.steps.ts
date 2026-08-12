import { When, Then } from '@cucumber/cucumber'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { execSync } from 'node:child_process'
import type { MidorWorld } from '../support/world'
import { REPO_ROOT } from '../support/env-bootstrap'

When('leo la versión de package.json', function (this: MidorWorld) {
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as {
    version: string
    name: string
  }
  this.packageVersion = pkg.version
  this.lastResult = pkg
})

Then('la versión es un semver no vacío', function (this: MidorWorld) {
  assert.ok(this.packageVersion)
  assert.match(this.packageVersion!, /^\d+\.\d+\.\d+/)
})

When('obtengo el SHA git del repositorio', function (this: MidorWorld) {
  try {
    this.gitSha = execSync('git rev-parse HEAD', { cwd: REPO_ROOT, encoding: 'utf8' }).trim()
  } catch {
    this.gitSha = null
  }
})

Then('el SHA es un hash de {int} caracteres hex', function (this: MidorWorld, len: number) {
  assert.ok(this.gitSha, 'git SHA no disponible')
  assert.equal(this.gitSha!.length, len)
  assert.match(this.gitSha!, /^[0-9a-f]+$/i)
})

Then('package.json y el User-Agent de bookmarks-api son coherentes en major.minor', async function (this: MidorWorld) {
  // bookmarks-api usa User-Agent MidorStudio/0.1.8 — debe alinear major.minor con package o documentar desfase
  const src = fs.readFileSync(path.join(REPO_ROOT, 'lib/x/bookmarks-api.ts'), 'utf8')
  const m = src.match(/MidorStudio\/(\d+\.\d+\.\d+)/)
  assert.ok(m, 'User-Agent MidorStudio/x.y.z no encontrado en bookmarks-api')
  const ua = m![1]!
  const pkgMajMin = this.packageVersion!.split('.').slice(0, 2).join('.')
  const uaMajMin = ua.split('.').slice(0, 2).join('.')
  // Acepta igualdad exacta o desfase documentado de patch en ventana de release
  assert.ok(
    pkgMajMin === uaMajMin || this.packageVersion === ua,
    `package=${this.packageVersion} ua=${ua} (se espera coherencia major.minor en release 0.1.8)`,
  )
})
