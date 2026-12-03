'use strict'

/**
 * Self-signed HTTPS fixture used to exercise the "ignore invalid TLS
 * certificates" option. Run with: node test/https-server.js
 */

const fs = require('fs')
const https = require('https')
const path = require('path')

const PORT = Number(process.env.PORT || 8443)

const PAGE = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Self-signed page</title></head>
<body>
    <h1 id="loaded">Self-signed page loaded</h1>
</body>
</html>`

const server = https.createServer({
    key: fs.readFileSync(path.join(__dirname, 'https-key.pem')),
    cert: fs.readFileSync(path.join(__dirname, 'https-cert.pem')),
}, (req, res) => {
    if (req.url === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: true, secure: true }))
        return
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(PAGE)
})

server.listen(PORT, () => {
    console.log(`[https-test-server] listening on https://127.0.0.1:${PORT}`)
})
