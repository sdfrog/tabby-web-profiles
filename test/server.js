'use strict'

/**
 * Local login-form fixture used to exercise the plugin's autofill end to end.
 * Run with: node test/server.js  (defaults to http://127.0.0.1:8123)
 */

const http = require('http')

const PORT = Number(process.env.PORT || 8123)
let lastSubmission = null
const probes = {}

const LOGIN_PAGE = `<!doctype html>
<html>
<head>
    <meta charset="utf-8">
    <title>Sign in</title>
</head>
<body>
    <h1>Sign in</h1>
    <form id="login-form" method="post" action="/submitted">
        <label>Username <input type="text" name="username" autocomplete="username"></label>
        <label>Password <input type="password" name="password" autocomplete="current-password"></label>
        <button type="submit">Log in</button>
    </form>
    <pre id="out"></pre>
    <script>
        if (location.search.indexOf('probe') !== -1) {
            setInterval(function () {
                var u = document.querySelector('input[name=username]').value
                var p = document.querySelector('input[name=password]').value
                fetch('/probe', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ href: location.href, username: u, password: p }),
                })
            }, 1000)
        }
        document.getElementById('login-form').addEventListener('submit', function (event) {
            event.preventDefault()
            const username = this.username.value
            const password = this.password.value
            window.__submitted = { username, password }
            document.getElementById('out').textContent = 'submitted:' + username + ':' + password
            fetch('/submitted', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password }),
            })
        })
    </script>
</body>
</html>`

const SPA_PAGE = `<!doctype html>
<html>
<head>
    <meta charset="utf-8">
    <title>SPA sign in</title>
</head>
<body>
    <div id="app">Loading&hellip;</div>
    <script>
        setTimeout(function () {
            document.getElementById('app').innerHTML = \`
                <form id="login-form">
                    <input type="email" name="email" autocomplete="username">
                    <input type="password" name="password" autocomplete="current-password">
                    <button type="submit">Continue</button>
                </form>\`
            document.getElementById('login-form').addEventListener('submit', function (event) {
                event.preventDefault()
                window.__submitted = { username: this.email.value, password: this.password.value }
            })
        }, 1500)
    </script>
</body>
</html>`

const EMBED_PAGE = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Embedded login</title></head>
<body>
    <h1>Third-party embed test</h1>
    <iframe src="http://localhost:${PORT}/login?probe=1" width="500" height="300"></iframe>
</body>
</html>`

const EMBED_SAME_PAGE = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Same-site embed</title></head>
<body>
    <h1>Same-site embed test</h1>
    <iframe src="http://127.0.0.1:${PORT}/login?probe=1&same=1" width="500" height="300"></iframe>
</body>
</html>`

const FIND_PAGE = `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Find test</title></head>
<body>
    <h1>Find in page test</h1>
    <p>alpha one</p>
    <p>alpha two</p>
    <p>alpha three</p>
    <p>beta alpha four</p>
</body>
</html>`

function readBody (req) {
    return new Promise(resolve => {
        let data = ''
        req.on('data', chunk => { data += chunk })
        req.on('end', () => resolve(data))
    })
}

const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${PORT}`)

    if (req.method === 'POST' && url.pathname === '/submitted') {
        try {
            lastSubmission = JSON.parse(await readBody(req))
        } catch {
            lastSubmission = { raw: await readBody(req) }
        }
        console.log('[test-server] received submission', lastSubmission)
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{"ok":true}')
        return
    }

    if (url.pathname === '/probe' && req.method === 'POST') {
        try {
            const probe = JSON.parse(await readBody(req))
            if (probe && probe.href) {
                probes[probe.href] = probe
            }
        } catch { /* ignore */ }
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end('{"ok":true}')
        return
    }

    if (url.pathname === '/status') {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ lastSubmission, probes }))
        return
    }

    if (url.pathname === '/embed2') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(EMBED_SAME_PAGE)
        return
    }

    if (url.pathname === '/embed') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(EMBED_PAGE)
        return
    }

    if (url.pathname === '/spa') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(SPA_PAGE)
        return
    }

    if (url.pathname === '/find') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        res.end(FIND_PAGE)
        return
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(LOGIN_PAGE)
})

server.listen(PORT, () => {
    console.log(`[test-server] listening on http://127.0.0.1:${PORT} (and localhost)`)
})
