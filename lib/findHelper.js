'use strict'

/**
 * In-page finder used instead of webContents.findInPage().
 *
 * Electron's native find-in-page returns no matches for WebContentsView
 * webContents (verified on Electron 43), so the tab searches the page itself.
 * The helper is injected into the page's main world, highlights all matches
 * with the CSS Custom Highlight API and selects the active one.
 *
 * The helper is a string because it is evaluated inside the page, not in the
 * plugin's own context. It is safe to inject repeatedly: the IIFE reuses an
 * existing helper instance when the page already has one.
 */
const FIND_HELPER = `
(function () {
    if (window.__tabbyWebProfilesFind && typeof window.__tabbyWebProfilesFind.search === 'function') {
        return window.__tabbyWebProfilesFind
    }
    var state = { query: null, ranges: [], active: -1 }
    var skip = /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|INPUT|SELECT|OPTION)$/
    var canHighlight = typeof Highlight !== 'undefined' && typeof CSS !== 'undefined' && !!CSS.highlights
    if (canHighlight) {
        try {
            var sheet = new CSSStyleSheet()
            sheet.replaceSync(
                '::highlight(tabby-web-profiles-find){background:rgba(255,214,0,.45);color:inherit}' +
                '::highlight(tabby-web-profiles-find-active){background:rgba(255,140,0,.9);color:#000}'
            )
            document.adoptedStyleSheets = document.adoptedStyleSheets.concat([sheet])
        } catch (e) {
            canHighlight = false
        }
    }
    function collect (needle) {
        var out = []
        if (!needle || !document.body) {
            return out
        }
        var lowerNeedle = needle.toLowerCase()
        var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
            acceptNode: function (node) {
                var parent = node.parentElement
                if (!parent || skip.test(parent.tagName)) {
                    return NodeFilter.FILTER_REJECT
                }
                if (!node.nodeValue) {
                    return NodeFilter.FILTER_REJECT
                }
                var style = window.getComputedStyle(parent)
                if (style.display === 'none' || style.visibility === 'hidden') {
                    return NodeFilter.FILTER_REJECT
                }
                return NodeFilter.FILTER_ACCEPT
            }
        })
        var node
        while ((node = walker.nextNode())) {
            var text = node.nodeValue
            var lower = text.toLowerCase()
            var index = lower.indexOf(lowerNeedle)
            while (index !== -1) {
                var range = document.createRange()
                range.setStart(node, index)
                range.setEnd(node, index + needle.length)
                if (range.getClientRects().length) {
                    out.push(range)
                    if (out.length >= 2000) {
                        return out
                    }
                }
                index = lower.indexOf(lowerNeedle, index + needle.length)
            }
        }
        return out
    }
    function paint () {
        if (!canHighlight) {
            return
        }
        var all = new Highlight()
        for (var i = 0; i < state.ranges.length; i++) {
            all.add(state.ranges[i])
        }
        CSS.highlights.set('tabby-web-profiles-find', all)
        if (state.active >= 0 && state.ranges[state.active]) {
            var active = new Highlight()
            active.add(state.ranges[state.active])
            CSS.highlights.set('tabby-web-profiles-find-active', active)
        } else {
            CSS.highlights.delete('tabby-web-profiles-find-active')
        }
    }
    function select (range) {
        try {
            var selection = window.getSelection()
            if (selection) {
                selection.removeAllRanges()
                selection.addRange(range)
            }
        } catch (e) { /* ignore */ }
        try {
            var parent = range.startContainer.parentElement
            if (parent) {
                parent.scrollIntoView({ block: 'center', inline: 'nearest' })
            }
        } catch (e) { /* ignore */ }
    }
    function search (query, forward, findNext) {
        var needle = String(query || '')
        if (!needle) {
            clear()
            return { count: 0, ordinal: 0 }
        }
        var stale = state.ranges.some(function (range) {
            return !range.startContainer.isConnected
        })
        if (needle !== state.query || stale) {
            state.query = needle
            state.ranges = collect(needle)
            state.active = -1
            findNext = false
        }
        var count = state.ranges.length
        if (!count) {
            paint()
            return { count: 0, ordinal: 0 }
        }
        if (findNext) {
            state.active = forward
                ? (state.active + 1) % count
                : (state.active - 1 + count) % count
        } else {
            state.active = forward ? 0 : count - 1
        }
        paint()
        select(state.ranges[state.active])
        return { count: count, ordinal: state.active + 1 }
    }
    function clear () {
        state.query = null
        state.ranges = []
        state.active = -1
        if (canHighlight) {
            CSS.highlights.delete('tabby-web-profiles-find')
            CSS.highlights.delete('tabby-web-profiles-find-active')
        }
        try {
            var selection = window.getSelection()
            if (selection) {
                selection.removeAllRanges()
            }
        } catch (e) { /* ignore */ }
    }
    window.__tabbyWebProfilesFind = { search: search, clear: clear }
    return window.__tabbyWebProfilesFind
})()
`

const READ_SELECTION_SCRIPT =
    'String((window.getSelection && window.getSelection().toString()) || "")'

function buildSearchScript (query, forward, findNext) {
    return `${FIND_HELPER}\n` +
        `window.__tabbyWebProfilesFind.search(${JSON.stringify(query)}, ` +
        `${forward !== false}, ${findNext === true})`
}

function buildClearFindScript () {
    return `${FIND_HELPER}\nwindow.__tabbyWebProfilesFind.clear()`
}

module.exports = {
    FIND_HELPER,
    READ_SELECTION_SCRIPT,
    buildSearchScript,
    buildClearFindScript,
}
