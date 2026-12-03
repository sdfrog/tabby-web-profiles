'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
    profileUsesStaticTitle,
    usesStaticTitle,
    staticTitleFor,
} = require('../../lib/titlePolicy')

test('web profiles use a static title by default', () => {
    assert.equal(profileUsesStaticTitle({}), true)
    assert.equal(profileUsesStaticTitle({ disableDynamicTitle: true }), true)
    assert.equal(profileUsesStaticTitle({ disableDynamicTitle: false }), false)
    assert.equal(profileUsesStaticTitle(null), true)
})

test('an explicit tab value can force a static title', () => {
    assert.equal(usesStaticTitle(true, { disableDynamicTitle: false }), true)
    assert.equal(usesStaticTitle(true, null), true)
})

test('the profile value decides when the tab value is missing or false', () => {
    assert.equal(usesStaticTitle(undefined, {}), true)
    assert.equal(usesStaticTitle(undefined, { disableDynamicTitle: false }), false)
    assert.equal(usesStaticTitle(false, {}), true)
    assert.equal(usesStaticTitle(false, { disableDynamicTitle: false }), false)
    assert.equal(usesStaticTitle(false, null), false)
})

test('the static title falls back to a readable label', () => {
    assert.equal(staticTitleFor({ name: 'My portal' }), 'My portal')
    assert.equal(staticTitleFor({ name: '' }), 'Web page')
    assert.equal(staticTitleFor(null), 'Web page')
})
