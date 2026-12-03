'use strict'

const {
    VAULT_SECRET_TYPE,
    vaultKeyFor,
    vaultKeyWithDescription,
} = require('./options')

/**
 * Small helpers shared by the profile provider, the settings component and
 * the autofill code. Keeping Vault access in one place makes the
 * "never prompt on a background page load" rule explicit and testable.
 */

function isVaultEnabled (vault) {
    return !!vault && typeof vault.isEnabled === 'function' && vault.isEnabled()
}

function isVaultOpen (vault) {
    return !!vault && typeof vault.isOpen === 'function' && vault.isOpen()
}

function isVaultCancelled (error) {
    return String(error).includes('Vault unlock cancelled')
}

async function readVaultPassword (vault, options, allowPrompt = false) {
    if (!isVaultEnabled(vault)) {
        return ''
    }
    // A locked Vault must not pop up an unlock dialog just because a page
    // was loaded. Callers that act on an explicit user gesture pass
    // allowPrompt=true.
    if (!allowPrompt && !isVaultOpen(vault)) {
        return ''
    }
    try {
        const secret = await vault.getSecret(VAULT_SECRET_TYPE, vaultKeyFor(options))
        return secret?.value || ''
    } catch (e) {
        if (!isVaultCancelled(e)) {
            console.warn('[tabby-web-profiles] Could not read password from Vault', e)
        }
        return ''
    }
}

async function saveVaultPassword (vault, options, password) {
    if (!isVaultEnabled(vault)) {
        throw new Error('Tabby Vault is disabled')
    }
    await vault.addSecret({
        type: VAULT_SECRET_TYPE,
        key: vaultKeyWithDescription(options),
        value: password,
    })
}

async function removeVaultPassword (vault, options) {
    if (!isVaultEnabled(vault)) {
        return false
    }
    await vault.removeSecret(VAULT_SECRET_TYPE, vaultKeyFor(options))
    return true
}

module.exports = {
    isVaultEnabled,
    isVaultOpen,
    isVaultCancelled,
    readVaultPassword,
    saveVaultPassword,
    removeVaultPassword,
}
