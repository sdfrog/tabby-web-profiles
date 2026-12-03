'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
    isVaultEnabled,
    isVaultOpen,
    isVaultCancelled,
    readVaultPassword,
    saveVaultPassword,
    removeVaultPassword,
} = require('../../lib/vault')

function fakeVault ({ enabled = true, open = true, value = 's3cret', error = null } = {}) {
    const calls = []
    return {
        calls,
        isEnabled: () => enabled,
        isOpen: () => open,
        getSecret: async (type, key) => {
            calls.push(['getSecret', type, key])
            if (error) {
                throw error
            }
            return { value }
        },
        addSecret: async secret => {
            calls.push(['addSecret', secret])
            if (error) {
                throw error
            }
        },
        removeSecret: async (type, key) => {
            calls.push(['removeSecret', type, key])
            if (error) {
                throw error
            }
        },
    }
}

const OPTIONS = { url: 'https://example.com/login', username: 'alice' }

test('isVaultEnabled and isVaultOpen tolerate missing services', () => {
    assert.equal(isVaultEnabled(null), false)
    assert.equal(isVaultOpen(null), false)
    assert.equal(isVaultEnabled(fakeVault()), true)
    assert.equal(isVaultOpen(fakeVault({ open: false })), false)
})

test('isVaultCancelled recognises the Tabby cancellation error', () => {
    assert.equal(isVaultCancelled(new Error('Vault unlock cancelled')), true)
    assert.equal(isVaultCancelled(new Error('something else')), false)
})

test('readVaultPassword returns nothing when the Vault is disabled', async () => {
    const vault = fakeVault({ enabled: false })
    assert.equal(await readVaultPassword(vault, OPTIONS), '')
    assert.equal(vault.calls.length, 0)
})

test('readVaultPassword does not prompt for a locked Vault by default', async () => {
    const vault = fakeVault({ open: false })
    assert.equal(await readVaultPassword(vault, OPTIONS), '')
    assert.equal(vault.calls.length, 0)
})

test('readVaultPassword may prompt for a locked Vault on an explicit action', async () => {
    const vault = fakeVault({ open: false, value: 'from-vault' })
    assert.equal(await readVaultPassword(vault, OPTIONS, true), 'from-vault')
    assert.equal(vault.calls.length, 1)
})

test('readVaultPassword returns a stored value and swallows cancellation', async () => {
    const vault = fakeVault({ value: 'from-vault' })
    assert.equal(await readVaultPassword(vault, OPTIONS), 'from-vault')

    const cancelled = fakeVault({ error: new Error('Vault unlock cancelled') })
    assert.equal(await readVaultPassword(cancelled, OPTIONS, true), '')
})

test('saveVaultPassword stores a described secret', async () => {
    const vault = fakeVault()
    await saveVaultPassword(vault, OPTIONS, 'new-password')

    assert.equal(vault.calls.length, 1)
    const [name, secret] = vault.calls[0]
    assert.equal(name, 'addSecret')
    assert.equal(secret.type, 'web:password')
    assert.equal(secret.key.origin, 'https://example.com')
    assert.equal(secret.key.username, 'alice')
    assert.match(secret.key.description, /alice/)
    assert.equal(secret.value, 'new-password')
})

test('saveVaultPassword rejects when the Vault is disabled', async () => {
    await assert.rejects(
        saveVaultPassword(fakeVault({ enabled: false }), OPTIONS, 'x'),
        /Vault is disabled/,
    )
})

test('removeVaultPassword removes by origin and username', async () => {
    const vault = fakeVault()
    assert.equal(await removeVaultPassword(vault, OPTIONS), true)
    assert.deepEqual(vault.calls[0], [
        'removeSecret',
        'web:password',
        { origin: 'https://example.com', username: 'alice' },
    ])

    const disabled = fakeVault({ enabled: false })
    assert.equal(await removeVaultPassword(disabled, OPTIONS), false)
    assert.equal(disabled.calls.length, 0)
})
