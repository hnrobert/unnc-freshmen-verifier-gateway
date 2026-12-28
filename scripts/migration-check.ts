/**
 * Commit-time guard: entity changes must ship with a new, REGISTERED migration.
 *
 *   node scripts/migration-check.ts <commit-msg-file>
 *
 * Ported from echora-backend's checkMigration.ts, adapted to this repo:
 *  - entity paths are server/entities/** (not src/entities)
 *  - migrations live in server/migrations and must ALSO be registered in the
 *    index.ts barrel (the barrel is what the runtime bundle and the CLI share —
 *    an unregistered migration file would silently never run).
 *  - comment-only entity edits (JSDoc, notes, whitespace) cannot change the
 *    schema, so they do not count as entity changes.
 *
 * Bypass: include "bypass migration check" in the commit message.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dirname, '..')
const migrationsDir = resolve(rootDir, 'server', 'migrations')

/** Run git with literal args (no shell), so paths never need quoting. */
const git = (...args: string[]): string => execFileSync('git', args, { cwd: rootDir }).toString()

const fail = (message: string): never => {
  console.error(message)
  console.error('Run: pnpm migration:generate --name=<Name>')
  console.error('To bypass temporarily, include "bypass migration check" in your commit message.')
  process.exit(1)
}

/** Parse `source` with the TypeScript compiler and print it without comments. */
const printCode = (source: string): string => {
  // Lazy: the compiler takes ~0.5s to load, so only commits touching an entity pay.
  const ts = createRequire(import.meta.url)('typescript') as typeof import('typescript')
  return ts
    .createPrinter({ removeComments: true })
    .printFile(ts.createSourceFile('entity.ts', source, ts.ScriptTarget.Latest, false))
}

/**
 * True when a staged entity edit is comments/whitespace only — i.e. cannot change
 * the schema. The parser (not regexes) decides what a comment is, so `//` inside
 * a string or regex literal is still code; two files differing only in comments
 * or formatting print identically with comments removed.
 */
const isCommentOnly = (status: string, oldPath: string, newPath: string): boolean => {
  // Deleted, or moved out of server/entities: the entity is gone — a schema change.
  if (status === 'D' || !newPath.startsWith('server/entities/')) return false
  const before = status === 'A' ? '' : git('show', `HEAD:${oldPath}`)
  return printCode(before) === printCode(git('show', `:${newPath}`))
}

const main = (): void => {
  // Optional commit-message bypass (first CLI arg, or git's default location).
  const msgArg = process.argv[2]
  const commitMsgPath = msgArg ? resolve(msgArg) : resolve(rootDir, '.git', 'COMMIT_EDITMSG')
  if (existsSync(commitMsgPath)) {
    if (readFileSync(commitMsgPath, 'utf8').includes('bypass migration check')) {
      console.log('bypass migration check directive found in commit message, skipping.')
      return
    }
  }

  const staged = git('diff', '--cached', '--name-status').trim()
  if (!staged) return

  // Rows are "M<TAB>path" or "R100<TAB>oldPath<TAB>newPath" (renames carry both paths).
  const lines = staged.split('\n').map((l) => l.trim().split(/\s+/))

  const entityLines = lines.filter((fields) =>
    fields.slice(1).some((p) => p.startsWith('server/entities/')),
  )
  if (!entityLines.length) return

  // Every staged entity file must be comments-only for the edit to skip this check.
  const schemaChanged = entityLines.some(
    ([status = '', oldPath = '', newPath]) => !isCommentOnly(status, oldPath, newPath ?? oldPath),
  )
  if (!schemaChanged) {
    console.log('Entity changes are comments/whitespace only — no migration required.')
    return
  }

  const migrationAdded = lines.some(
    ([status, p]) => status === 'A' && p?.startsWith('server/migrations/'),
  )
  if (!migrationAdded) {
    fail('Entity changes detected without a new migration.')
  }

  // Every migration file (except the barrel + README) must be imported by the
  // barrel — that import list is what the server actually executes.
  const files = existsSync(migrationsDir)
    ? readdirSync(migrationsDir).filter((f) => /^\d+-.*\.ts$/.test(f))
    : []
  if (!files.length) fail('No migration files found after entity changes.')

  const barrel = readFileSync(resolve(migrationsDir, 'index.ts'), 'utf8')
  const unregistered = files.filter((f) => !barrel.includes(`./${f.replace(/\.ts$/, '')}`))
  if (unregistered.length) {
    fail(
      `Migration file(s) not registered in server/migrations/index.ts: ${unregistered.join(', ')}`,
    )
  }
}

main()
