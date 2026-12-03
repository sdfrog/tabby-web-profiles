'use strict'

/**
 * Tiny opt-in diagnostics hook.
 *
 * Set TABBY_WEB_PROFILES_DEBUG=1 before starting Tabby to expose live services
 * as `window.__tabbyWebProfiles` in the developer console. This is intentionally
 * disabled by default so nothing is added to the global scope of a normal run.
 */
const enabled = typeof process !== 'undefined' && !!(process.env && process.env.TABBY_WEB_PROFILES_DEBUG)
const state = {}

function expose (name, value) {
    if (!enabled) {
        return
    }
    state[name] = value
    try {
        globalThis.__tabbyWebProfiles = state
    } catch { /* ignore */ }
}

module.exports = {
    enabled,
    expose,
}
