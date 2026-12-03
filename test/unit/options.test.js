'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
    normalizeUrl,
    parseUrl,
    originOf,
    hostKey,
    isSameSite,
    urlMatchScore,
    findProfileForUrl,
    normalizeOptions,
    vaultKeyFor,
    vaultKeyWithDescription,
    suggestedNameForUrl,
    DEFAULTS,
} = require('../../lib/options')

test('normalizeUrl adds a scheme and keeps explicit ones', () => {
    assert.equal(normalizeUrl('example.com'), 'https://example.com/')
    assert.equal(normalizeUrl('  https://example.com/a?b=1  '), 'https://example.com/a?b=1')
    assert.equal(normalizeUrl('http://localhost:8123/login'), 'http://localhost:8123/login')
    assert.equal(normalizeUrl(''), '')
    assert.equal(normalizeUrl('https://'), 'https://')
})

test('parseUrl and originOf handle invalid input', () => {
    assert.equal(parseUrl(''), null)
    assert.equal(parseUrl('not a url'), null)
    assert.equal(originOf('example.com'), 'https://example.com')
    assert.equal(originOf(''), '')
})

test('hostKey drops www and default ports', () => {
    assert.equal(hostKey(new URL('https://www.Example.com/x')), 'example.com')
    assert.equal(hostKey(new URL('https://example.com:8443/x')), 'example.com:8443')
    assert.equal(hostKey(null), '')
})

test('isSameSite accepts subdomains but not protocol or port changes', () => {
    assert.equal(isSameSite('https://example.com/a', 'https://example.com/b'), true)
    assert.equal(isSameSite('https://example.com', 'https://www.example.com'), true)
    assert.equal(isSameSite('https://app.example.com', 'https://example.com'), true)
    assert.equal(isSameSite('https://example.com', 'https://app.example.com'), true)
    assert.equal(isSameSite('https://example.com', 'http://example.com'), false)
    assert.equal(isSameSite('https://example.com', 'https://example.com:8443'), false)
    assert.equal(isSameSite('https://example.com', 'https://example.com.evil.tld'), false)
    assert.equal(isSameSite('https://example.com', 'https://unrelated.tld'), false)
    assert.equal(isSameSite('', 'https://example.com'), false)
})

test('urlMatchScore ranks exact, path, root and login pages', () => {
    assert.equal(urlMatchScore('https://example.com/login', 'https://example.com/login'), 100)
    assert.equal(urlMatchScore('https://example.com/login?a=1', 'https://example.com/login?a=2'), 95)
    assert.equal(urlMatchScore('https://example.com/', 'https://example.com/dashboard'), 80)
    assert.equal(urlMatchScore('https://example.com/app', 'https://example.com/app/settings'), 80)
    assert.equal(urlMatchScore('https://example.com/foo', 'https://example.com/login'), 60)
    assert.equal(urlMatchScore('https://example.com/foo', 'https://example.com/bar'), 20)
    assert.equal(urlMatchScore('https://example.com/login', 'https://unrelated.tld/login'), 0)
})

test('findProfileForUrl picks the best web profile and enforces the threshold', () => {
    const profiles = [
        { id: 'root', type: 'web', options: { url: 'https://example.com/' } },
        { id: 'login', type: 'web', options: { url: 'https://example.com/login' } },
        { id: 'other-type', type: 'ssh', options: { url: 'https://example.com/login' } },
        { id: 'builtin', type: 'web', isBuiltin: true, options: { url: 'https://example.com/login' } },
        { id: 'template', type: 'web', isBuiltin: true, isTemplate: true, options: {} },
    ]

    assert.equal(findProfileForUrl(profiles, 'https://example.com/login').id, 'login')
    assert.equal(findProfileForUrl(profiles, 'https://example.com/dashboard').id, 'root')
    assert.equal(findProfileForUrl([
        { id: 'foo', type: 'web', options: { url: 'https://example.com/foo' } },
    ], 'https://example.com/bar'), null)
    assert.equal(findProfileForUrl([], 'https://example.com/'), null)
    assert.equal(findProfileForUrl(profiles, 'https://unrelated.tld/login'), null)
})

test('normalizeOptions merges defaults without mutating the input', () => {
    const profile = {
        options: {
            url: 'https://example.com',
            username: 'user',
        },
    }
    const options = normalizeOptions(profile)

    assert.equal(options.url, 'https://example.com')
    assert.equal(options.username, 'user')
    assert.equal(options.autofill, DEFAULTS.autofill)
    assert.equal(options.showAddressBar, true)
    assert.equal(options.ignoreCertificateErrors, false)
    assert.equal(profile.options.password, undefined)
})

test('normalizeOptions keeps an explicitly empty URL empty', () => {
    const options = normalizeOptions({ options: { url: '', username: '' } })
    assert.equal(options.url, '')
    assert.equal(options.username, '')
})

test('vault keys use origin and username', () => {
    const key = vaultKeyFor({ url: 'https://www.example.com/login', username: 'alice' })
    assert.deepEqual(key, { origin: 'https://www.example.com', username: 'alice' })
    assert.deepEqual(vaultKeyFor({ url: '', username: '' }), { origin: '', username: '' })
})

test('vaultKeyWithDescription includes a human-readable description', () => {
    const key = vaultKeyWithDescription({ url: 'https://example.com', username: 'alice' })
    assert.equal(key.origin, 'https://example.com')
    assert.equal(key.username, 'alice')
    assert.match(key.description, /alice/)
    assert.match(key.description, /https:\/\/example\.com/)
})

test('suggestedNameForUrl uses the host without www', () => {
    assert.equal(suggestedNameForUrl('https://www.example.com/x'), 'example.com')
    assert.equal(suggestedNameForUrl('http://localhost:8123'), 'localhost')
    assert.equal(suggestedNameForUrl(''), 'Web page')
})
