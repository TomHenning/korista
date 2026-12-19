// Runs the type check and the tests, both even when the first fails, so one run shows every
// problem. Exits non-zero if either failed. Used by `npm test`.
import { spawnSync } from 'node:child_process'

const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'inherit', shell: process.platform === 'win32' }).status ?? 1
const typecheck = run('npm', ['run', '--silent', 'typecheck'])
const tests = run('npx', ['vitest', 'run'])
process.exit(typecheck || tests)
