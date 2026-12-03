'use strict'

const {
    normalizeOptions,
    findProfileForUrl,
    isSameSite,
} = require('./options')
const { readVaultPassword } = require('./vault')

const hookedWebContents = new WeakSet()
const scheduleTimers = new WeakMap()
const runTokens = new WeakMap()

/**
 * This function is serialized and executed inside the page (and its frames).
 * It must not reference anything outside its own body.
 *
 * It fills a username/password field if one is visible, retries while the page
 * is still rendering, and keeps observing the DOM for a while so that login
 * forms rendered later by a SPA are still filled.
 */
function pageAutofill (cfg) {
    return new Promise(resolve => {
        const DOCUMENT_POSITION_FOLLOWING = 4
        let submitted = false
        let finished = false
        let observer = null
        let watchTimer = null

        function isVisible (el) {
            if (!el || el.disabled || el.readOnly) {
                return false
            }
            const style = window.getComputedStyle(el)
            if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || style.opacity === '0') {
                return false
            }
            const rect = el.getBoundingClientRect()
            return rect.width > 0 && rect.height > 0
        }

        function collect (root, selector, out, seen) {
            if (!root || typeof root.querySelectorAll !== 'function') {
                return out
            }
            let nodes = []
            try {
                nodes = Array.from(root.querySelectorAll(selector))
            } catch {
                nodes = []
            }
            for (const node of nodes) {
                if (!seen.has(node)) {
                    seen.add(node)
                    out.push(node)
                }
            }
            let all = []
            try {
                all = Array.from(root.querySelectorAll('*'))
            } catch {
                all = []
            }
            for (const node of all) {
                if (node.shadowRoot) {
                    collect(node.shadowRoot, selector, out, seen)
                }
            }
            return out
        }

        function query (selector) {
            return collect(document, selector, [], new Set())
        }

        function formOf (el) {
            return el?.form || el?.closest?.('form') || null
        }

        function sameForm (a, b) {
            const fa = formOf(a)
            const fb = formOf(b)
            return !!fa && !!fb && fa === fb
        }

        function isBefore (a, b) {
            try {
                return !!(a.compareDocumentPosition(b) & DOCUMENT_POSITION_FOLLOWING)
            } catch {
                return false
            }
        }

        function pickPassword () {
            let candidates = []
            if (cfg.passwordSelector) {
                candidates = query(cfg.passwordSelector)
            }
            if (!candidates.length) {
                candidates = query('input[type="password"], input[autocomplete="current-password"]')
            }
            return candidates.find(el => isVisible(el) && el.tagName === 'INPUT') || null
        }

        function userScore (el, password) {
            let score = 0
            const type = (el.getAttribute('type') || 'text').toLowerCase()
            const autocomplete = (el.getAttribute('autocomplete') || '').toLowerCase()
            const haystack = [
                el.name,
                el.id,
                el.placeholder,
                el.getAttribute('aria-label'),
                el.getAttribute('data-testid'),
            ].filter(Boolean).join(' ').toLowerCase()

            if (password && sameForm(el, password)) {
                score += 100
            }
            if (autocomplete === 'username' || autocomplete === 'email') {
                score += 80
            }
            if (type === 'email') {
                score += 40
            }
            if (type === 'search') {
                score -= 60
            }
            if (type === 'password' || type === 'hidden' || type === 'submit' || type === 'button' || type === 'checkbox' || type === 'radio') {
                score -= 200
            }
            if (/user|login|email|e-mail|account|screenname|nickname|логин|почта/.test(haystack)) {
                score += 30
            }
            if (password && isBefore(el, password)) {
                score += 20
            }
            return score
        }

        function pickUsername (password) {
            if (cfg.usernameSelector) {
                const custom = query(cfg.usernameSelector).find(el => isVisible(el) && el.tagName === 'INPUT')
                if (custom) {
                    return custom
                }
            }

            const selectors = [
                'input[autocomplete="username"]',
                'input[autocomplete="email"]',
                'input[type="email"]',
                'input[type="text"]',
                'input[type="tel"]',
                'input:not([type])',
            ]
            const seen = new Set()
            const candidates = []
            for (const selector of selectors) {
                for (const el of query(selector)) {
                    if (!seen.has(el)) {
                        seen.add(el)
                        candidates.push(el)
                    }
                }
            }

            let best = null
            let bestScore = -Infinity
            for (const el of candidates) {
                if (!isVisible(el)) {
                    continue
                }
                const score = userScore(el, password)
                if (score > bestScore) {
                    best = el
                    bestScore = score
                }
            }

            if (!password && bestScore < 80) {
                return null
            }
            return bestScore > 0 ? best : null
        }

        function setValue (el, value) {
            if (!el || value == null || value === '') {
                return false
            }
            if (el.value === value) {
                return true
            }
            if (!cfg.overwrite && el.value && el.value.trim() !== '') {
                return false
            }
            try {
                el.focus()
                const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
                const descriptor = Object.getOwnPropertyDescriptor(proto, 'value')
                if (descriptor && descriptor.set) {
                    descriptor.set.call(el, value)
                } else {
                    el.value = value
                }
                el.dispatchEvent(new Event('input', { bubbles: true }))
                el.dispatchEvent(new Event('change', { bubbles: true }))
                return true
            } catch {
                return false
            }
        }

        function submitForm (password, username) {
            if (cfg.submitSelector) {
                const custom = query(cfg.submitSelector).find(isVisible)
                if (custom) {
                    custom.click()
                    return true
                }
            }

            const form = formOf(password) || formOf(username)
            if (form) {
                const buttons = Array.from(form.querySelectorAll('button, input[type="submit"], [role="button"]'))
                const button = buttons.find(el => {
                    if (!isVisible(el)) {
                        return false
                    }
                    if (el.getAttribute('type') === 'submit') {
                        return true
                    }
                    const text = `${el.innerText || ''} ${el.value || ''}`.trim()
                    return /sign\s*in|log\s*in|login|continue|next|submit|войти|вход|далее|продолжить/i.test(text)
                })
                if (button) {
                    button.click()
                    return true
                }
                if (typeof form.requestSubmit === 'function') {
                    form.requestSubmit()
                    return true
                }
            }

            if (password) {
                for (const type of ['keydown', 'keypress', 'keyup']) {
                    password.dispatchEvent(new KeyboardEvent(type, {
                        key: 'Enter',
                        code: 'Enter',
                        keyCode: 13,
                        which: 13,
                        bubbles: true,
                    }))
                }
                return true
            }
            return false
        }

        function fillOnce () {
            const password = pickPassword()
            const username = pickUsername(password)
            const usernameFilled = !!(cfg.username && username && setValue(username, cfg.username))
            const passwordFilled = !!(cfg.password && password && setValue(password, cfg.password))

            const usernameReady = !cfg.username || usernameFilled
            const passwordReady = !cfg.password || passwordFilled
            const ready = usernameReady && passwordReady
            const usernameStep = !!cfg.username && usernameFilled && !password && !!cfg.autoSubmit

            return {
                passwordField: !!password,
                usernameField: !!username,
                usernameFilled,
                passwordFilled,
                ready,
                // A filled username with no password field on the page: the
                // site likely asks for the password on the next screen.
                usernameStep,
                sawField: !!(password || username),
            }
        }

        function stopWatching () {
            finished = true
            if (observer) {
                observer.disconnect()
                observer = null
            }
            if (watchTimer) {
                clearTimeout(watchTimer)
                watchTimer = null
            }
        }

        function maybeSubmit (result) {
            if (!cfg.autoSubmit || submitted) {
                return false
            }
            if (!result.ready && !result.usernameStep) {
                return false
            }
            submitted = true
            const password = pickPassword()
            const username = pickUsername(password)
            setTimeout(() => {
                try {
                    submitForm(password, username)
                } catch { /* the page may have navigated */ }
            }, Math.max(0, Number(cfg.submitDelay) || 0))
            return true
        }

        function startWatching () {
            if (finished || !document.documentElement || typeof MutationObserver !== 'function') {
                return
            }
            const duration = Math.max(1000, Number(cfg.watchDuration) || 20000)
            observer = new MutationObserver(() => {
                if (finished) {
                    return
                }
                let result
                try {
                    result = fillOnce()
                } catch {
                    return
                }
                if ((result.ready || result.usernameStep) && maybeSubmit(result)) {
                    stopWatching()
                }
            })
            try {
                observer.observe(document.documentElement, { childList: true, subtree: true })
            } catch {
                observer = null
                return
            }
            watchTimer = setTimeout(stopWatching, duration)
        }

        let attempts = 0
        const maxAttempts = Math.max(1, Number(cfg.maxAttempts) || 1)

        const attempt = () => {
            attempts++
            let result
            try {
                result = fillOnce()
            } catch (e) {
                result = {
                    error: String(e),
                    ready: false,
                    usernameStep: false,
                    sawField: false,
                    passwordField: false,
                    usernameField: false,
                    usernameFilled: false,
                    passwordFilled: false,
                }
            }
            result.attempts = attempts

            // The normal case: everything we have credentials for was filled.
            if (result.ready) {
                result.submitted = maybeSubmit(result)
                resolve(result)
                startWatching()
                return
            }

            // A username-only step that should be submitted to reach the
            // password screen.
            if (result.usernameStep && maybeSubmit(result)) {
                result.submitted = true
                resolve(result)
                startWatching()
                return
            }

            if (attempts < maxAttempts) {
                setTimeout(attempt, Math.max(50, Number(cfg.retryDelay) || 500))
                return
            }

            // Out of retries. Keep watching if we saw at least one login field:
            // SPAs often render the password field later.
            if (result.sawField) {
                startWatching()
            }
            resolve(result)
        }

        setTimeout(attempt, Math.max(0, Number(cfg.fillDelay) || 0))
    })
}

function buildAutofillScript (config) {
    return `(${pageAutofill.toString()})(${JSON.stringify(config)})`
}

function getConfig (tab) {
    return tab?.config?.store ?? null
}

function getVault (tab) {
    return tab?.config?.vault ?? null
}

/**
 * Resolve the profile that should be filled into this tab.
 *
 * If the tab was opened from a profile we use that profile, but only while
 * the tab is still on the same site as the saved URL. If the user navigated
 * elsewhere, credentials must not follow them.
 *
 * Otherwise we look for a saved profile whose URL matches the current page.
 */
function resolveProfile (tab) {
    const explicit = tab?.webProfile
    if (explicit?.options?.url) {
        if (isSameSite(explicit.options.url, tab.url)) {
            return { profile: explicit, explicit: true }
        }
        return null
    }
    const config = getConfig(tab)
    const profile = findProfileForUrl(config?.profiles, tab?.url)
    return profile ? { profile, explicit: false } : null
}

async function resolvePassword (tab, options, allowPrompt) {
    if (options.password) {
        return options.password
    }
    if (!options.useVault) {
        return ''
    }
    return readVaultPassword(getVault(tab), options, allowPrompt === true)
}

function frameUrl (frame) {
    try {
        return frame?.url ?? ''
    } catch {
        return ''
    }
}

function parentFrame (frame) {
    try {
        return frame?.parent || null
    } catch {
        return null
    }
}

/**
 * Only fill frames that belong to the saved profile's site. This prevents
 * credentials from being injected into unrelated third-party iframes
 * embedded in the page.
 *
 * A frame without a URL of its own (`about:blank`, `about:srcdoc`) inherits
 * the trust of its parent chain, so a third-party widget cannot create a
 * blank iframe and receive the credentials.
 */
function frameIsAllowed (frame, options) {
    let current = frame
    for (let depth = 0; current && depth < 8; depth++) {
        const url = frameUrl(current)
        if (url && url !== 'about:blank' && url !== 'about:srcdoc') {
            return isSameSite(url, options.url)
        }
        current = parentFrame(current)
    }
    // The main frame, or an opaque frame without a usable parent URL.
    return true
}

/**
 * Run the autofill script in every same-site frame.
 *
 * Returns one promise per executed frame so callers that want user feedback can
 * wait for the page to report back what it found.
 */
function runInFrames (webContents, script, token, tab, options) {
    const mainFrame = webContents.mainFrame
    const frames = mainFrame?.framesInSubtree ?? (mainFrame ? [mainFrame] : [])
    const pending = []
    for (const frame of frames) {
        if (!frame) {
            continue
        }
        if (!frameIsAllowed(frame, options)) {
            continue
        }
        try {
            if (typeof frame.isDestroyed === 'function' && frame.isDestroyed()) {
                continue
            }
            const promise = Promise.resolve(frame.executeJavaScript(script, true))
                .then(result => {
                    if (runTokens.get(tab) !== token) {
                        return null
                    }
                    if (result?.usernameFilled || result?.passwordFilled) {
                        console.log('[tabby-web-profiles] Autofilled login form', {
                            url: tab.url,
                            username: !!result.usernameFilled,
                            password: !!result.passwordFilled,
                        })
                    }
                    return result
                })
                .catch(() => null)
            pending.push(promise)
        } catch { /* frame is not ready */ }
    }
    return pending
}

function withTimeout (promise, ms) {
    return Promise.race([
        promise,
        new Promise(resolve => setTimeout(() => resolve(null), ms)),
    ])
}

async function runAutofill (tab, options = {}) {
    const webContents = tab?.view?.webContents
    if (!webContents || (typeof webContents.isDestroyed === 'function' && webContents.isDestroyed())) {
        return { matched: false, reason: 'no-view' }
    }

    const match = resolveProfile(tab)
    if (!match) {
        return { matched: false, reason: 'no-profile' }
    }

    const profileOptions = normalizeOptions(match.profile)
    if (profileOptions.autofill === false && !options.force) {
        return { matched: true, reason: 'disabled', profile: match.profile }
    }

    // Only an explicit user action (the context menu) may unlock the Vault.
    // Background page loads must not pop up a passphrase dialog.
    const password = await resolvePassword(tab, profileOptions, options.allowPrompt === true)
    if (!profileOptions.username && !password) {
        return { matched: true, reason: 'no-credentials', profile: match.profile }
    }

    const token = (runTokens.get(tab) || 0) + 1
    runTokens.set(tab, token)

    const config = {
        username: profileOptions.username || '',
        password: password || '',
        autoSubmit: !!profileOptions.autoSubmit,
        overwrite: !!options.force,
        usernameSelector: profileOptions.usernameSelector || '',
        passwordSelector: profileOptions.passwordSelector || '',
        submitSelector: profileOptions.submitSelector || '',
        fillDelay: profileOptions.fillDelay,
        retryDelay: profileOptions.retryDelay,
        maxAttempts: profileOptions.maxAttempts,
        submitDelay: profileOptions.submitDelay,
        watchDuration: profileOptions.watchDuration,
    }

    const pending = runInFrames(webContents, buildAutofillScript(config), token, tab, profileOptions)
    const result = { matched: true, profile: match.profile, explicit: match.explicit }

    if (options.awaitResult) {
        const waitMs = Math.max(1500, Number(config.fillDelay) + Number(config.maxAttempts) * Number(config.retryDelay) + 2000)
        const settled = await withTimeout(Promise.all(pending), waitMs)
        const frames = (settled || []).filter(Boolean)
        result.filled = frames.some(r => r.usernameFilled || r.passwordFilled)
        result.sawField = frames.some(r => r.sawField)
        result.submitted = frames.some(r => r.submitted)
        result.frames = frames
    }

    return result
}

function scheduleAutofill (tab, delay = 350) {
    const oldTimer = scheduleTimers.get(tab)
    if (oldTimer) {
        clearTimeout(oldTimer)
    }
    const timer = setTimeout(() => {
        scheduleTimers.delete(tab)
        runAutofill(tab).catch(e => console.warn('[tabby-web-profiles] Autofill failed', e))
    }, delay)
    scheduleTimers.set(tab, timer)
}

function attachAutofillHooks (tab) {
    const webContents = tab?.view?.webContents
    if (!webContents) {
        return
    }
    if (hookedWebContents.has(webContents)) {
        return
    }
    hookedWebContents.add(webContents)

    const schedule = () => scheduleAutofill(tab)
    for (const event of [
        'dom-ready',
        'did-finish-load',
        'did-frame-finish-load',
        'did-navigate',
        'did-navigate-in-page',
    ]) {
        try {
            webContents.on(event, schedule)
        } catch { /* event not supported */ }
    }

    try {
        tab.destroyed$.subscribe(() => {
            hookedWebContents.delete(webContents)
            const timer = scheduleTimers.get(tab)
            if (timer) {
                clearTimeout(timer)
            }
            scheduleTimers.delete(tab)
            runTokens.delete(tab)
        })
    } catch { /* non-standard tab */ }
}

module.exports = {
    buildAutofillScript,
    pageAutofill,
    attachAutofillHooks,
    scheduleAutofill,
    runAutofill,
    resolveProfile,
    resolvePassword,
}
