'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
    FIND_HELPER,
    READ_SELECTION_SCRIPT,
    buildSearchScript,
    buildClearFindScript,
} = require('../../lib/findHelper')

test('buildSearchScript passes the query safely', () => {
    const script = buildSearchScript('a"b\\c\n', true, false)
    assert.match(script, /window\.__tabbyWebProfilesFind\.search\("a\\"b\\\\c\\n", true, false\)$/)
    assert.match(script, /__tabbyWebProfilesFind/)
})

test('buildSearchScript normalises the direction flags', () => {
    assert.match(buildSearchScript('x', false, true), /search\("x", false, true\)$/)
    assert.match(buildSearchScript('x'), /search\("x", true, false\)$/)
})

test('buildClearFindScript clears highlights and selection', () => {
    const script = buildClearFindScript()
    assert.match(script, /__tabbyWebProfilesFind\.clear\(\)$/)
    assert.ok(script.startsWith(FIND_HELPER))
})

test('the page helper is self-contained', () => {
    assert.match(FIND_HELPER, /window\.__tabbyWebProfilesFind = \{ search: search, clear: clear \}/)
    assert.match(READ_SELECTION_SCRIPT, /getSelection/)
})
