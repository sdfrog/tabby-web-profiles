'use strict'

/**
 * Type used for web passwords stored in the Tabby Vault.
 */
const VAULT_SECRET_TYPE = 'web:password'

/**
 * Defaults for a web profile's `options` object.
 * Keep this JSON-friendly: it is merged into the Tabby config.
 */
const DEFAULTS = {
    url: '',
    username: '',
    password: '',
    useVault: false,
    autofill: true,
    autoSubmit: false,
    showAddressBar: true,
    // Trust self-signed/expired certificates for this profile only.
    ignoreCertificateErrors: false,
    usernameSelector: '',
    passwordSelector: '',
    submitSelector: '',
    // Delay before the first attempt (ms)
    fillDelay: 600,
    // Delay between retries while waiting for a login form to render (ms)
    retryDelay: 700,
    // How many times to retry on one page load
    maxAttempts: 5,
    // Delay between filling and submitting the form (ms)
    submitDelay: 400,
    // How long to keep watching a SPA for late-arriving login fields (ms)
    watchDuration: 20000,
}

function isObject (value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function normalizeUrl (input) {
    let value = String(input || '').trim()
    if (!value) {
        return ''
    }
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) {
        value = `https://${value}`
    }
    try {
        return new URL(value).toString()
    } catch {
        return value
    }
}

function parseUrl (input) {
    try {
        return new URL(normalizeUrl(input))
    } catch {
        return null
    }
}

function originOf (input) {
    const parsed = parseUrl(input)
    return parsed ? parsed.origin : ''
}

/**
 * Hostname (without a leading `www.`) plus an explicit port.
 * Default ports are omitted by the URL parser, which is what we want.
 */
function hostKey (parsed) {
    if (!parsed) {
        return ''
    }
    const host = (parsed.hostname || '').toLowerCase().replace(/^www\./, '')
    return parsed.port ? `${host}:${parsed.port}` : host
}

/**
 * Are two URLs on the same site?
 *
 * This is deliberately more permissive than origin equality so that
 * `example.com`, `www.example.com` and `app.example.com` can share a saved
 * login, but it never matches unrelated domains such as `example.com.evil.tld`.
 * The protocol and port must match, so credentials never cross an
 * HTTPS -> HTTP downgrade.
 */
function isSameSite (a, b) {
    const ua = typeof a === 'string' ? parseUrl(a) : a
    const ub = typeof b === 'string' ? parseUrl(b) : b
    if (!ua || !ub || ua.protocol !== ub.protocol) {
        return false
    }
    const ha = hostKey(ua)
    const hb = hostKey(ub)
    if (!ha || !hb) {
        return false
    }
    return ha === hb || ha.endsWith(`.${hb}`) || hb.endsWith(`.${ha}`)
}

function trimPath (path) {
    if (!path || path === '/') {
        return '/'
    }
    return path.replace(/\/+$/, '') || '/'
}

function loginLikePath (path) {
    return /(^|\/)(login|log-in|signin|sign-in|auth|authorize|sso|session|account\/login|users\/sign_in)(\/|$)/i.test(path)
}

/**
 * How well a saved profile URL matches the URL currently shown in the tab.
 * Higher is better. 0 means no match.
 */
function urlMatchScore (profileUrl, currentUrl) {
    const a = parseUrl(profileUrl)
    const b = parseUrl(currentUrl)
    if (!a || !b || !isSameSite(a, b)) {
        return 0
    }

    const aPath = trimPath(a.pathname)
    const bPath = trimPath(b.pathname)
    const aFull = `${aPath}${a.search}`
    const bFull = `${bPath}${b.search}`

    if (aFull === bFull) {
        return 100
    }
    if (aPath === bPath) {
        return 95
    }
    if (aPath === '/' || bPath === '/' || bPath.startsWith(`${aPath}/`) || aPath.startsWith(`${bPath}/`)) {
        return 80
    }
    if (loginLikePath(bPath)) {
        return 60
    }
    return 20
}

/**
 * Find the best saved web profile for a URL.
 * Only reasonably close matches are returned; a same-site page with a
 * completely different path does not qualify.
 */
function findProfileForUrl (profiles, currentUrl) {
    let best = null
    let bestScore = 0
    for (const profile of profiles || []) {
        if (!profile || profile.type !== 'web' || profile.isBuiltin) {
            continue
        }
        const score = urlMatchScore(profile.options?.url, currentUrl)
        if (score > bestScore) {
            best = profile
            bestScore = score
        }
    }
    return bestScore >= 60 ? best : null
}

/**
 * Merge profile options with defaults without mutating either object.
 */
function normalizeOptions (profileOrOptions) {
    const raw = isObject(profileOrOptions) && isObject(profileOrOptions.options)
        ? profileOrOptions.options
        : (profileOrOptions || {})
    return {
        ...DEFAULTS,
        ...raw,
        // A missing/empty URL must stay empty, not become the default host.
        url: raw.url ?? DEFAULTS.url,
        username: raw.username ?? DEFAULTS.username,
        password: raw.password ?? DEFAULTS.password,
    }
}

/**
 * Key used for the password stored in the Tabby Vault.
 * Lookups deliberately pass only origin+username, so changing a profile's
 * display name does not lose the password.
 */
function vaultKeyFor (options) {
    return {
        origin: originOf(options?.url),
        username: options?.username || '',
    }
}

function vaultKeyWithDescription (options, description) {
    return {
        ...vaultKeyFor(options),
        description: description || `Web password for ${options?.username || '(no username)'} ` +
            `@ ${originOf(options?.url) || '(no URL)'}`,
    }
}

function suggestedNameForUrl (input) {
    const parsed = parseUrl(input)
    if (!parsed) {
        return 'Web page'
    }
    return (parsed.hostname || '').replace(/^www\./, '') || 'Web page'
}

module.exports = {
    VAULT_SECRET_TYPE,
    DEFAULTS,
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
}
