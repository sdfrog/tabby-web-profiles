'use strict'

/**
 * Run the unit tests with an explicit file list.
 *
 * `node --test <directory>` works on Node 20 but not on Node 22, while glob
 * patterns work on Node 22 but not on Node 20. Passing the files explicitly
 * keeps `npm test` working on every supported Node version.
 */

const { readdirSync } = require('fs')
const { join } = require('path')
const { spawnSync } = require('child_process')

const dir = join('test', 'unit')
const files = readdirSync(dir)
    .filter(name => name.endsWith('.test.js'))
    .sort()
    .map(name => join(dir, name))

const result = spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' })
if (result.error) {
    throw result.error
}
process.exit(result.status === null ? 1 : result.status)
