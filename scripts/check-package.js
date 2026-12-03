'use strict'

/**
 * Verify that the published tarball contains exactly the runtime files.
 *
 * `npm pack --dry-run` is used so nothing is written to disk. Run with
 * `npm run check:package`; CI calls it as part of `npm run check`.
 */

const { execFileSync } = require('child_process')

const REQUIRED = [
    'package.json',
    'index.js',
    'lib/plugin.js',
    'lib/webTab.js',
    'lib/webTabView.js',
    'lib/certificates.js',
    'lib/findHelper.js',
    'lib/autofill.js',
    'lib/vault.js',
    'lib/options.js',
    'lib/titlePolicy.js',
    'lib/profileProvider.js',
    'lib/settingsComponent.js',
    'lib/integrations.js',
    'lib/debug.js',
    'README.md',
    'LICENSE',
]

const FORBIDDEN_PREFIXES = [
    'test/',
    'scripts/',
    '.github/',
    'research/',
    'dist/',
]

function pack () {
    const args = ['pack', '--dry-run', '--json']
    // When run through `npm run`, npm exposes its CLI entry point. Calling it
    // with the current Node binary avoids the Windows EINVAL error that occurs
    // when spawnSync is asked to execute `npm.cmd` directly.
    const npmCli = process.env.npm_execpath
    let output
    if (npmCli) {
        output = execFileSync(process.execPath, [npmCli, ...args], {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        })
    } else {
        const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm'
        output = execFileSync(npm, args, {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: process.platform === 'win32',
        })
    }
    // npm may prepend notices; the JSON payload is the last array/object.
    const start = output.indexOf('[')
    const parsed = JSON.parse(start === -1 ? output : output.slice(start))
    return parsed[0]
}

function main () {
    const result = pack()
    const files = result.files.map(file => file.path)
    const problems = []

    for (const required of REQUIRED) {
        if (!files.includes(required)) {
            problems.push(`missing ${required}`)
        }
    }

    for (const file of files) {
        if (FORBIDDEN_PREFIXES.some(prefix => file.startsWith(prefix))) {
            problems.push(`unexpected ${file}`)
        }
        if (file.endsWith('.tgz') || file.endsWith('.zip')) {
            problems.push(`unexpected ${file}`)
        }
    }

    if (problems.length) {
        console.error('Package check failed:')
        for (const problem of problems) {
            console.error(`  - ${problem}`)
        }
        process.exit(1)
    }

    console.log(`Package ${result.name}@${result.version} contains ${files.length} files.`)
}

main()
