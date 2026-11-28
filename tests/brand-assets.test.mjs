import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { ensurePngAsset } from '../scripts/ensure-brand-assets.mjs'

const originalPath = new URL('../src/components/manshya/assets/manshya-logo.png', import.meta.url)

async function withAsset(content, run) {
  const directory = await mkdtemp(join(tmpdir(), 'manshya-logo-'))
  const path = join(directory, 'logo.png')
  try { await writeFile(path, content); await run(path) }
  finally { await rm(directory, { recursive: true, force: true }) }
}

test('the original PNG decodes without changing its pixels or fetching LFS again', async () => {
  const original = await readFile(originalPath)
  await withAsset(original, async path => {
    const dimensions = await ensurePngAsset(path, () => assert.fail('A valid asset should not be fetched again.'))
    assert.deepEqual(dimensions, { width: 1372, height: 312 })
    assert.deepEqual(await readFile(path), original)
  })
})

test('a restored-checkout LFS pointer is hydrated before image decoding', async () => {
  const original = await readFile(originalPath)
  const pointer = `version https://git-lfs.github.com/spec/v1\noid sha256:${createHash('sha256').update(original).digest('hex')}\nsize ${original.length}\n`
  await withAsset(pointer, async path => {
    let restores = 0
    const result = await ensurePngAsset(path, async () => { restores += 1; await writeFile(path, original) })
    assert.equal(restores, 1)
    assert.deepEqual(result, { width: 1372, height: 312 })
  })
})

test('an unresolved pointer fails explicitly rather than reaching Next.js', async () => {
  await withAsset('version https://git-lfs.github.com/spec/v1\n', async path => {
    await assert.rejects(ensurePngAsset(path, () => {}), /not PNG image data/)
  })
})

test('other invalid image content is rejected without an unrelated LFS download', async () => {
  await withAsset('not a PNG file', async path => {
    await assert.rejects(ensurePngAsset(path, () => assert.fail('Not an LFS pointer.')), /not PNG image data/)
  })
})
