import assert from 'node:assert/strict'
import { satisfies } from 'semver'
import { test } from 'node:test'
import { readFile, access } from 'node:fs/promises'

test('release packages have built entry points and no installation or preparation hooks', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  for (const hook of ['preinstall', 'install', 'postinstall', 'prepare', 'prepack', 'prepublish', 'prepublishOnly', 'publish']) {
    assert.equal(pkg.scripts?.[hook], undefined, `${hook} can trigger Git dependency preparation`)
  }
  for (const entry of [pkg.main, pkg.exports['./client'], pkg.dsh.bundle.patch]) {
    await access(new URL(`../${entry}`, import.meta.url))
  }
  assert.ok(pkg.files.includes('lib'))
})

test('pi-ai is shared with Harness instead of installing another provider dependency tree', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(pkg.dependencies?.['@earendil-works/pi-ai'], undefined)
  const adapter = JSON.parse(await readFile(new URL('../node_modules/@deepseek-ai/dsh-llm-pi-ai/package.json', import.meta.url), 'utf8'))
  assert.ok(satisfies(pkg.devDependencies['@earendil-works/pi-ai'], adapter.dependencies['@earendil-works/pi-ai']))
})

test('Harness peer ranges declare 0.3.x support in both manifest and lockfile', async () => {
  const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
  const lock = JSON.parse(await readFile(new URL('../package-lock.json', import.meta.url), 'utf8'))
  for (const [name, range] of Object.entries(pkg.peerDependencies)) {
    assert.ok(satisfies(pkg.devDependencies[name], range), name)
    if (name.startsWith('@deepseek-ai/dsh-')) {
      for (const version of ['0.2.1-alpha.2', '0.3.0-alpha.1', '0.3.0-rc.1', '0.3.0', '0.3.1']) {
        assert.ok(satisfies(version, range), `${name} must accept ${version}`)
      }
      assert.equal(satisfies('0.4.0', range), false)
    }
    assert.equal(lock.packages[''].peerDependencies?.[name], pkg.peerDependencies[name], `${name} lockfile range`)
  }
})
