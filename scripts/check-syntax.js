'use strict'

/**
 * Cross-platform syntax check for every JavaScript file that is part of the
 * plugin, its tooling and its tests. Run with `npm run lint`.
 */

const { readdirSync, statSync } = require('fs')
const { join, relative } = require('path')
const { execFileSync } = require('child_process')

const ROOT = join(__dirname, '..')
const SKIP_DIRS = new Set(['node_modules', 'dist', 'research', 'archive', '.git'])
const ROOTS = ['index.js', 'lib', 'scripts', 'test']

function walk (target, files) {
    let stat
    try {
        stat = statSync(target)
    } catch {
        return
    }
    if (stat.isFile()) {
        if (target.endsWith('.js')) {
            files.push(target)
        }
        return
    }
    if (!stat.isDirectory()) {
        return
    }
    for (const entry of readdirSync(target)) {
        if (SKIP_DIRS.has(entry)) {
            continue
        }
        walk(join(target, entry), files)
    }
}

const files = []
for (const root of ROOTS) {
    walk(join(ROOT, root), files)
}

let failed = 0
for (const file of files) {
    try {
        execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' })
    } catch (e) {
        failed++
        console.error(`Syntax error: ${relative(ROOT, file)}`)
        if (e.stderr) {
            console.error(String(e.stderr))
        }
    }
}

if (failed) {
    console.error(`\n${failed} file(s) failed the syntax check.`)
    process.exit(1)
}

console.log(`Checked ${files.length} JavaScript file(s).`)
