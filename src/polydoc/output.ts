import { chmod, lstat, mkdir, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { UserInputError } from './errors.js'

/**
 * Raw-byte ceiling above which a screenshot is not inlined as an MCP image block.
 * Base64 inflates by ~4/3, so this keeps inline images well under the ~1 MB that
 * clients tend to choke on; larger captures are returned as a path only.
 */
export const SCREENSHOT_INLINE_MAX_BYTES = 512 * 1024

/**
 * Resolve a caller-supplied output name to an absolute path inside the jail root.
 * Refuses absolute paths and any '..' traversal, so a written file can never
 * escape POLYDOC_OUTPUT_DIR.
 */
export function jailPath(outputDir: string, name: string): string {
  const trimmed = name.trim()
  if (!trimmed) {
    throw new UserInputError('filename must not be empty')
  }
  if (path.isAbsolute(trimmed)) {
    throw new UserInputError('filename must be a relative name, not an absolute path')
  }
  if (trimmed.split(/[\\/]/).includes('..')) {
    throw new UserInputError("filename must not contain '..' path segments")
  }
  const abs = path.resolve(outputDir, trimmed)
  if (abs !== outputDir && !abs.startsWith(outputDir + path.sep)) {
    throw new UserInputError('resolved output path escapes the configured output directory')
  }
  return abs
}

/** Write bytes to a jailed path under outputDir, creating the directory as needed. */
export async function writeBinaryFile(
  outputDir: string,
  name: string,
  bytes: Uint8Array
): Promise<string> {
  const abs = jailPath(outputDir, name)
  await mkdir(path.dirname(abs), { recursive: true })
  await writeFile(abs, bytes)
  return abs
}

export type WriteFileFn = typeof writeBinaryFile

/** Folder under the output directory that new API keys are written into. */
export const KEYS_DIR_NAME = 'keys'

/**
 * The default outputDir sits in the shared temp directory. Refuse a keys folder
 * another local user could swap or read: the output folder must be owned by this
 * user and writable by nobody else, and the keys folder must be a real directory
 * (not a link) owned by this user.
 */
async function assertPrivate(outputDir: string, keysDir: string): Promise<void> {
  const uid = process.getuid?.()
  if (uid === undefined) return // Windows: no POSIX owner or mode bits
  const out = await stat(outputDir)
  if (out.uid !== uid || (out.mode & 0o022) !== 0) {
    throw new UserInputError(
      `${outputDir} must be owned by this user and writable by nobody else before a key is written there. Set POLYDOC_OUTPUT_DIR to a private folder.`
    )
  }
  const keys = await lstat(keysDir)
  if (!keys.isDirectory() || keys.uid !== uid) {
    throw new UserInputError(
      `${keysDir} must be a folder owned by this user, not a link. Remove it or set POLYDOC_OUTPUT_DIR to a private folder.`
    )
  }
}

/**
 * Create the keys folder under outputDir, readable only by its owner, with a
 * .gitignore that keeps every key out of git when outputDir is inside a repo.
 * Returns the folder's absolute path.
 */
export async function prepareKeysDir(outputDir: string): Promise<string> {
  const dir = path.join(outputDir, KEYS_DIR_NAME)
  await mkdir(dir, { recursive: true, mode: 0o700 })
  await assertPrivate(outputDir, dir)
  await chmod(dir, 0o700)
  try {
    await writeFile(path.join(dir, '.gitignore'), '*\n', { flag: 'wx' })
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
  }
  return dir
}

/**
 * Write a new key to a file in keysDir, readable only by its owner. Refuses to
 * overwrite an existing file. Returns the file's absolute path.
 */
export async function writeKeyFile(keysDir: string, name: string, key: string): Promise<string> {
  const abs = jailPath(keysDir, name)
  await writeFile(abs, `${key}\n`, { flag: 'wx', mode: 0o600 })
  return abs
}
