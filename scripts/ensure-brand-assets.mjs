import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const logoPath = 'src/components/manshya/assets/manshya-logo.png'
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

function restoreLogo() {
  const result = spawnSync('git', ['lfs', 'pull', `--include=${logoPath}`], {
    cwd: projectRoot,
    stdio: 'inherit',
    timeout: 120_000,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  })
  if (result.error || result.status !== 0) {
    throw new Error(`Unable to restore the supplied logo from Git LFS. Run git lfs pull --include='${logoPath}' before starting or building.`, { cause: result.error })
  }
}

export async function ensurePngAsset(path = resolve(projectRoot, logoPath), restore = restoreLogo) {
  let bytes = await readFile(path)
  if (bytes.toString('utf8', 0, 100).startsWith('version https://git-lfs.github.com/spec/v1')) {
    await restore()
    bytes = await readFile(path)
  }
  if (!bytes.subarray(0, pngSignature.length).equals(pngSignature)) {
    throw new Error('The supplied Manshya logo is not PNG image data. Restore the original Git LFS asset; do not rename a pointer file as an image.')
  }
  // Decode the complete image, not just its header, before Next.js imports it.
  const { info } = await sharp(bytes).raw().toBuffer({ resolveWithObject: true })
  if (!info.width || !info.height) throw new Error('The supplied Manshya logo has invalid image dimensions.')
  return { width: info.width, height: info.height }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  await ensurePngAsset()
}
