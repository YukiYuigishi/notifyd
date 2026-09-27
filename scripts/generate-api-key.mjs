import { randomBytes } from 'node:crypto'

const [label, ...projects] = process.argv.slice(2)
if (
  !label ||
  !/^[A-Za-z0-9_-]{1,64}$/.test(label) ||
  projects.some((project) => !project.trim() || project.length > 100)
) {
  console.error('Usage: node scripts/generate-api-key.mjs LABEL [PROJECT ...]')
  process.exit(1)
}

// stdout is secret material; redirect it into a private file when provisioning.
process.stdout.write(
  `${JSON.stringify(
    [
      {
        label,
        token: randomBytes(32).toString('base64url'),
        enabled: true,
        ...(projects.length ? { projects } : {}),
        rateLimit: 30,
      },
    ],
    null,
    2,
  )}\n`,
)
