'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const {
    WEB_SESSION_PARTITION,
    WEB_SESSION_PARTITION_INSECURE,
    webSessionPartition,
    isCertificateError,
} = require('../../lib/certificates')

test('webSessionPartition uses a dedicated insecure session', () => {
    assert.equal(webSessionPartition(false), WEB_SESSION_PARTITION)
    assert.equal(webSessionPartition(true), WEB_SESSION_PARTITION_INSECURE)
    assert.notEqual(WEB_SESSION_PARTITION, WEB_SESSION_PARTITION_INSECURE)
})

test('isCertificateError recognises Chromium certificate errors', () => {
    assert.equal(isCertificateError(-202, 'ERR_CERT_AUTHORITY_INVALID'), true)
    assert.equal(isCertificateError(-200, ''), true)
    assert.equal(isCertificateError(-219, ''), true)
    assert.equal(isCertificateError(-220, ''), false)
    assert.equal(isCertificateError(-199, ''), false)
    assert.equal(isCertificateError(-3, 'ERR_ABORTED'), false)
    assert.equal(isCertificateError(0, 'SSL_ERROR_BAD_CERT_DOMAIN'), true)
    assert.equal(isCertificateError(0, 'ERR_CONNECTION_REFUSED'), false)
})
