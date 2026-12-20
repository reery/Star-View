// Runs independent read-only check commands side by side and reports every failure.
// Usage: node scripts/run-checks.ts '<command>' ['<command>' ...]
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(exec)
const commands = process.argv.slice(2)
let next = 0

// Bound simultaneous checks: each loads the catalogs into memory.
await Promise.all(Array.from({ length: Math.min(4, commands.length) }, async () => {
  while (next < commands.length) {
    const command = commands[next++]!
    try {
      const { stdout, stderr } = await run(command, { maxBuffer: Infinity })
      process.stdout.write(stdout)
      process.stderr.write(stderr)
    } catch (error) {
      const { stdout = '', stderr = '' } = error as { stdout?: string; stderr?: string }
      console.error(`Failed: ${command}\n${stdout}${stderr}`)
      process.exitCode = 1
    }
  }
}))
