'use strict'

/**
 * Session and certificate handling for web profile tabs.
 *
 * Web profile tabs use their own sessions, separate from Tabby's own session,
 * so certificate handling only affects web pages.
 *
 * Chromium caches certificate verdicts for the lifetime of a session, so pages
 * opened from a profile that trusts invalid certificates use a dedicated
 * session. The regular session keeps Chromium's default verification.
 */

const WEB_SESSION_PARTITION = 'persist:tabby-web-profiles'
const WEB_SESSION_PARTITION_INSECURE = 'persist:tabby-web-profiles-insecure'

// Chromium net errors -200..-219 are certificate errors such as
// ERR_CERT_AUTHORITY_INVALID (-202).
const CERT_ERROR_MIN = -219
const CERT_ERROR_MAX = -200

const certVerifyInstalled = new Set()

function webSessionPartition (ignoreCertificates) {
    return ignoreCertificates ? WEB_SESSION_PARTITION_INSECURE : WEB_SESSION_PARTITION
}

function isCertificateError (errorCode, description) {
    return (errorCode >= CERT_ERROR_MIN && errorCode <= CERT_ERROR_MAX)
        || /(CERT_|SSL_)/.test(description || '')
}

/**
 * Trust any certificate in the dedicated "insecure" session. This session is
 * only used by profiles that have the option enabled, so other tabs and
 * Tabby's own traffic keep normal certificate verification.
 */
function installCertificateVerifyProc (webContents, partition) {
    if (certVerifyInstalled.has(partition)) {
        return
    }

    // Loaded lazily so the pure helpers in this module can be unit tested
    // outside Electron.
    const remote = require('@electron/remote')

    let session = null
    try {
        session = webContents?.session
    } catch { /* remote object unavailable */ }
    if (!session?.setCertificateVerifyProc) {
        try {
            session = remote.session?.fromPartition?.(partition)
        } catch { /* remote session unavailable */ }
    }
    if (!session?.setCertificateVerifyProc) {
        console.warn('[tabby-web-profiles] Certificate handler is not available; the ignore-certificates option will have no effect')
        return
    }

    try {
        session.setCertificateVerifyProc((_request, callback) => {
            // 0 - trust the certificate.
            callback(0)
        })
        certVerifyInstalled.add(partition)
    } catch (e) {
        console.warn('[tabby-web-profiles] Could not install the certificate handler', e)
    }
}

module.exports = {
    WEB_SESSION_PARTITION,
    WEB_SESSION_PARTITION_INSECURE,
    webSessionPartition,
    isCertificateError,
    installCertificateVerifyProc,
}
