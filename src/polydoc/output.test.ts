import { describe, expect, it } from 'vitest'
import os from 'node:os'
import path from 'node:path'
import { chmod, mkdir, mkdtemp, readFile, rm, stat, symlink } from 'node:fs/promises'
import { jailPath, prepareKeysDir, writeBinaryFile, writeKeyFile } from './output.js'
import { UserInputError } from './errors.js'

describe('jailPath', () => {
  const root = path.resolve('/var/data/polydoc')

  it('resolves a bare filename inside the jail', () => {
    expect(jailPath(root, 'report.pdf')).toBe(path.join(root, 'report.pdf'))
  })

  it('allows a relative subpath inside the jail', () => {
    expect(jailPath(root, 'sub/report.pdf')).toBe(path.join(root, 'sub', 'report.pdf'))
  })

  it('rejects absolute paths', () => {
    expect(() => jailPath(root, '/etc/passwd')).toThrow(UserInputError)
  })

  it('rejects .. traversal', () => {
    expect(() => jailPath(root, '../escape.pdf')).toThrow(UserInputError)
    expect(() => jailPath(root, 'a/../../escape.pdf')).toThrow(UserInputError)
  })

  it('rejects empty names', () => {
    expect(() => jailPath(root, '   ')).toThrow(UserInputError)
  })
})

describe('writeBinaryFile', () => {
  it('writes bytes and returns the absolute jailed path', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'polydoc-test-'))
    try {
      const bytes = new Uint8Array([1, 2, 3, 4])
      const p = await writeBinaryFile(dir, 'out/file.bin', bytes)
      expect(p).toBe(path.join(dir, 'out', 'file.bin'))
      const read = await readFile(p)
      expect(new Uint8Array(read)).toEqual(bytes)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('refuses to write outside the jail', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'polydoc-test-'))
    try {
      await expect(
        writeBinaryFile(dir, '../escape.bin', new Uint8Array([0]))
      ).rejects.toThrow(UserInputError)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe.skipIf(process.platform === 'win32')('key files', () => {
  it('makes an owner-only keys folder with a .gitignore that ignores everything', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'polydoc-keys-'))
    try {
      const dir = await prepareKeysDir(root)
      expect(dir).toBe(path.join(root, 'keys'))
      expect((await stat(dir)).mode & 0o777).toBe(0o700)
      expect(await readFile(path.join(dir, '.gitignore'), 'utf8')).toBe('*\n')
      // A second call keeps the folder and its .gitignore.
      await prepareKeysDir(root)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('refuses an output folder others can write to', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'polydoc-keys-'))
    try {
      await chmod(root, 0o777)
      await expect(prepareKeysDir(root)).rejects.toThrow(/writable by nobody else/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('refuses a keys folder that is a link', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'polydoc-keys-'))
    try {
      await mkdir(path.join(root, 'elsewhere'))
      await symlink(path.join(root, 'elsewhere'), path.join(root, 'keys'))
      await expect(prepareKeysDir(root)).rejects.toThrow(/not a link/)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })

  it('writes a key readable only by its owner and never overwrites a file', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'polydoc-keys-'))
    try {
      const dir = await prepareKeysDir(root)
      const file = await writeKeyFile(dir, 'acme-1.key', 'api_secret')
      expect(file).toBe(path.join(dir, 'acme-1.key'))
      expect((await stat(file)).mode & 0o777).toBe(0o600)
      expect(await readFile(file, 'utf8')).toBe('api_secret\n')

      await expect(writeKeyFile(dir, 'acme-1.key', 'api_other')).rejects.toMatchObject({
        code: 'EEXIST',
      })
      expect(await readFile(file, 'utf8')).toBe('api_secret\n')
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
