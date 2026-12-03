'use strict'

/**
 * Standalone web tab.
 *
 * This is an embedded browser tab built directly on Electron's
 * WebContentsView.
 *
 * Layout: Tabby renders the Angular part of the tab (toolbar, find bar, error
 * overlay) inside the page, while the actual page is a native WebContentsView
 * layered on top of the Tabby window. The view's bounds are kept in sync with
 * the `.view-host` element.
 */

const {
    Component,
    Injector,
    NgZone,
    ElementRef,
    Injectable,
    inject,
} = require('@angular/core')
const {
    BaseTabComponent,
    AppService,
    ConfigService,
    HotkeysService,
    SplitTabComponent,
    TabRecoveryProvider,
} = require('tabby-core')
const remote = require('@electron/remote')

const { normalizeUrl } = require('./options')
const { usesStaticTitle, staticTitleFor } = require('./titlePolicy')
const { attachAutofillHooks } = require('./autofill')
const {
    webSessionPartition,
    isCertificateError,
    installCertificateVerifyProc,
} = require('./certificates')
const {
    READ_SELECTION_SCRIPT,
    buildSearchScript,
    buildClearFindScript,
} = require('./findHelper')
const { TEMPLATE, STYLES } = require('./webTabView')

const MODIFIER_KEYS = ['Control', 'Shift', 'Alt', 'Meta']
const FUNCTION_KEY = /^F\d{1,2}$/
const COVERAGE_INTERVAL = 33
const FIND_DEBOUNCE = 150
const FIND_SELECTION_MAX_LENGTH = 200
const ANGULAR_RENDER_DELAY = 30

class WebTabComponent extends BaseTabComponent {
    constructor () {
        const injector = inject(Injector)
        super(injector)

        this.url = ''
        this.showAddressBar = true

        this.zone = injector.get(NgZone)
        this.app = injector.get(AppService)
        this.hotkeys = injector.get(HotkeysService)
        this.config = injector.get(ConfigService)
        this.elementRef = injector.get(ElementRef)

        this.addressBarValue = ''
        this.viewCreated = false
        this.loadError = null
        this.certificateError = false
        this.createdIgnoreCertificates = null
        // Core Tabby reads this property when saving a recovery token. It is
        // also passed as a tab input when a tab is opened or recovered.
        this.disableDynamicTitle = false

        this.findVisible = false
        this.findQuery = ''
        this.findStatus = ''
        this.findSearchedQuery = ''
        this.findSequence = 0
        this.findTimer = 0

        this.win = undefined
        this.view = undefined
        this.boundsWatch = 0
        this.lastCoverageCheck = 0
        this.lastBounds = ''
        this.attached = false
        this.visible = false
        this.gestures = new Set()
        this.overlayParked = false
        this.viewFocused = false
        this.claimingPaneFocus = false
        this.forwardedKeys = new Set()

        this.setTitle('Web page')
    }

    get isSplit () {
        return (this.splitParent?.getAllTabs().length ?? 0) > 1
    }

    get splitParent () {
        return this.parent instanceof SplitTabComponent ? this.parent : null
    }

    ignoreCertificateErrors () {
        return this.webProfile?.options?.ignoreCertificateErrors === true
    }

    /**
     * "Disable dynamic tab title" is a core Tabby profile field. For web tabs
     * it means: keep the profile (connection) name instead of following the
     * page's <title>.
     */
    usesStaticTitle () {
        return usesStaticTitle(this.disableDynamicTitle, this.webProfile)
    }

    applyTitlePolicy (pageTitle) {
        this.disableDynamicTitle = this.usesStaticTitle()
        if (this.disableDynamicTitle) {
            this.setTitle(staticTitleFor(this.webProfile))
            return
        }
        if (pageTitle) {
            this.setTitle(pageTitle)
        }
    }

    refreshTitleOption () {
        const id = this.webProfile?.id
        if (!id) {
            return
        }
        const profile = (this.config.store.profiles ?? []).find(p => p?.id === id)
        if (!profile) {
            return
        }
        this.webProfile.name = profile.name || ''
        this.webProfile.disableDynamicTitle = profile.disableDynamicTitle !== false
        this.disableDynamicTitle = this.webProfile.disableDynamicTitle
        let pageTitle = ''
        try {
            pageTitle = this.view?.webContents.getTitle() || ''
        } catch { /* view is gone */ }
        this.applyTitlePolicy(pageTitle)
    }

    /**
     * Profiles are edited in a modal while tabs may already be open. Pull the
     * current certificate option so Retry can pick up a change without
     * reopening the profile from scratch.
     */
    refreshCertificateOption () {
        const id = this.webProfile?.id
        if (!id) {
            return false
        }
        const profile = (this.config.store.profiles ?? []).find(p => p?.id === id)
        if (!profile) {
            return false
        }
        const value = profile.options?.ignoreCertificateErrors === true
        if (!this.webProfile.options) {
            this.webProfile.options = {}
        }
        const changed = this.webProfile.options.ignoreCertificateErrors !== value
        this.webProfile.options.ignoreCertificateErrors = value
        return changed
    }

    sessionMismatch () {
        return this.viewCreated && this.createdIgnoreCertificates !== this.ignoreCertificateErrors()
    }

    ngAfterViewInit () {
        this.host = this.elementRef.nativeElement.querySelector('.view-host')
        this.addressBarValue = this.url
        this.applyTitlePolicy()
        this.bindTabEvents()
    }

    bindTabEvents () {
        this.subscribeUntilDestroyed(this.visibility$, visible => {
            if (visible && this.url && !this.viewCreated) {
                this.createView()
            }
            this.setVisible(visible)
        })
        this.subscribeUntilDestroyed(this.focused$, () => this.focusView())

        this.addEventListenerUntilDestroyed(this.elementRef.nativeElement, 'keydown', event => {
            if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key || '').toLowerCase() === 'f') {
                event.preventDefault()
                event.stopPropagation()
                this.zone.run(() => this.openFind())
            }
        })

        this.subscribeUntilDestroyed(this.config.changed$, () => {
            this.refreshTitleOption()
            const changed = this.refreshCertificateOption()
            if (!changed) {
                return
            }
            if (this.certificateError && this.ignoreCertificateErrors()) {
                this.retry()
            } else if (this.sessionMismatch()) {
                // The option changed for an already open tab: recreate the
                // view so its new session (and certificate policy) applies.
                this.destroyView()
                this.createView()
            }
        })

        this.subscribeUntilDestroyed(this.hotkeys.hotkey$, hk => {
            if (hk === 'rearrange-panes' && this.visible) {
                this.setGesture('rearrange', true)
            }
        })
        this.subscribeUntilDestroyed(this.hotkeys.hotkeyOff$, hk => {
            if (hk === 'rearrange-panes') {
                this.setGesture('rearrange', false)
            }
        })
        this.subscribeUntilDestroyed(this.app.tabDragActive$, tab => {
            this.setGesture('drag', !!tab && this.visible)
        })

        this.watchSpannerDrag()
    }

    ngOnDestroy () {
        super.ngOnDestroy()
        this.destroyView()
    }

    closePane () {
        this.destroy()
    }

    close () {
        this.destroy()
    }

    retry () {
        this.refreshCertificateOption()
        const needsNewSession = this.viewCreated
            && this.certificateError
            && this.createdIgnoreCertificates !== this.ignoreCertificateErrors()
        this.loadError = null
        this.certificateError = false
        if (needsNewSession) {
            // Chromium caches certificate verdicts for a session, so switching
            // the option requires a view created in the matching session.
            this.destroyView()
            this.createView()
        } else if (this.url) {
            this.loadUrl(this.url)
        }
    }

    goBack () {
        this.view?.webContents.goBack()
    }

    goForward () {
        this.view?.webContents.goForward()
    }

    reload () {
        this.view?.webContents.reload()
    }

    findInput () {
        return this.elementRef?.nativeElement?.querySelector('.find-input') || null
    }

    focusFindInput () {
        // Wait for Angular to render the bar before moving focus into it.
        setTimeout(() => {
            try {
                remote.getCurrentWebContents().focus()
            } catch { /* window is gone */ }
            const input = this.findInput()
            if (input) {
                input.focus()
                input.select()
            }
        }, ANGULAR_RENDER_DELAY)
    }

    openFind () {
        if (!this.view || this.loadError) {
            return
        }
        const wasVisible = this.findVisible
        this.zone.run(() => {
            this.findVisible = true
        })
        this.focusFindInput()
        if (!this.findQuery) {
            this.findSelectedText()
        } else if (!wasVisible) {
            // Reopened with the previous query: restart from the first match.
            this.zone.run(() => this.runFind(true))
        }
    }

    findSelectedText () {
        if (!this.view) {
            return
        }
        this.view.webContents.executeJavaScript(READ_SELECTION_SCRIPT).then(selection => {
            const text = String(selection || '').trim()
            if (!text || text.length > FIND_SELECTION_MAX_LENGTH || this.findQuery) {
                return
            }
            this.zone.run(() => {
                this.findQuery = text
                this.findSearchedQuery = ''
                this.runFind(true)
                this.focusFindInput()
            })
        }).catch(() => { /* page may be gone */ })
    }

    closeFind () {
        clearTimeout(this.findTimer)
        this.findTimer = 0
        this.zone.run(() => {
            this.findVisible = false
            this.findStatus = ''
            this.findSearchedQuery = ''
        })
        this.clearFindHighlight()
        // Let Angular remove the bar before handing the keyboard back to the page.
        setTimeout(() => this.focusView(), ANGULAR_RENDER_DELAY)
    }

    onFindQueryChange (value) {
        this.findQuery = value
        this.findSearchedQuery = ''
        this.findStatus = ''
        clearTimeout(this.findTimer)
        this.findTimer = 0
        if (!value.trim()) {
            this.clearFindHighlight()
            return
        }
        this.findTimer = setTimeout(() => {
            this.findTimer = 0
            this.runFind(true)
        }, FIND_DEBOUNCE)
    }

    onFindKeydown (event) {
        if (event.key === 'Escape') {
            event.preventDefault()
            this.closeFind()
            return
        }
        if (event.key === 'Enter') {
            event.preventDefault()
            this.runFind(!event.shiftKey)
        }
    }

    async runFind (forward = true) {
        const query = this.findQuery
        if (!query.trim() || !this.view) {
            return
        }
        clearTimeout(this.findTimer)
        this.findTimer = 0
        const findNext = query === this.findSearchedQuery
        this.findSearchedQuery = query
        const sequence = ++this.findSequence
        try {
            const result = await this.view.webContents.executeJavaScript(
                buildSearchScript(query, forward, findNext)
            )
            if (sequence !== this.findSequence || !this.findVisible) {
                return
            }
            this.zone.run(() => {
                this.findStatus = result && result.count > 0
                    ? `${result.ordinal}/${result.count}`
                    : 'No matches'
            })
        } catch { /* page may be gone */ }
    }

    clearFindHighlight () {
        this.findSequence++
        try {
            this.view?.webContents.executeJavaScript(buildClearFindScript())
                .catch(() => { /* page gone */ })
        } catch { /* view already gone */ }
    }

    resetFind () {
        clearTimeout(this.findTimer)
        this.findTimer = 0
        this.findSequence++
        this.findVisible = false
        this.findQuery = ''
        this.findStatus = ''
        this.findSearchedQuery = ''
    }

    navigate () {
        this.open(normalizeUrl(this.addressBarValue))
    }

    open (value) {
        if (!value) {
            return
        }
        this.loadUrl(value)
        this.blurOwnInputs()
        this.takeKeyboard()
        this.recoveryStateChangedHint.next()
    }

    loadUrl (value) {
        this.url = value
        this.addressBarValue = value
        this.loadError = null
        this.certificateError = false
        if (!this.viewCreated) {
            this.createView()
            return
        }
        this.applyViewVisibility()
        this.view?.webContents.loadURL(value).catch(() => { /* handled via did-fail-load */ })
    }

    async getRecoveryToken () {
        return {
            type: 'web-profile-tab',
            url: this.url,
            showAddressBar: this.showAddressBar,
            ignoreCertificateErrors: this.ignoreCertificateErrors(),
            name: this.webProfile?.name || '',
            disableDynamicTitle: this.disableDynamicTitle,
        }
    }

    ownInput () {
        const active = document.activeElement
        const host = this.elementRef?.nativeElement
        if (active && host && host.contains(active) && active.tagName === 'INPUT') {
            return active
        }
        return null
    }

    blurOwnInputs () {
        this.zone.run(() => this.ownInput()?.blur())
    }

    takeKeyboard () {
        if (this.viewFocused || this.overlayParked) {
            return
        }
        this.view?.webContents.focus()
    }

    focusView () {
        if (this.claimingPaneFocus || this.overlayParked || !this.visible || this.ownInput()) {
            return
        }
        const parent = this.splitParent
        if (parent && parent.getFocusedTab() !== this) {
            return
        }
        this.takeKeyboard()
    }

    claimPaneFocus () {
        const parent = this.splitParent
        if (!parent || parent.getFocusedTab() === this || this.gestures.has('resize')) {
            return
        }
        this.claimingPaneFocus = true
        try {
            this.zone.run(() => parent.focus(this))
        } finally {
            this.claimingPaneFocus = false
        }
    }

    watchSpannerDrag () {
        this.addEventListenerUntilDestroyed(document.documentElement, 'mousedown', event => {
            if (this.visible && event.target?.closest?.('split-tab-spanner')) {
                this.setGesture('resize', true)
            }
        }, true)
        this.addEventListenerUntilDestroyed(document.documentElement, 'mouseup', () => {
            this.setGesture('resize', false)
        }, true)
    }

    setGesture (name, active) {
        if (active === this.gestures.has(name)) {
            return
        }
        if (active) {
            this.gestures.add(name)
        } else {
            this.gestures.delete(name)
        }
        this.syncOverlay()
    }

    isCovered () {
        const host = this.host
        if (!host || !this.visible || !this.view || this.loadError) {
            return false
        }
        const r = host.getBoundingClientRect()
        if (!r.width || !r.height) {
            return false
        }
        const inset = 2
        const xs = [r.left + inset, r.left + r.width / 2, r.right - inset]
        const ys = [r.top + inset, r.top + r.height / 2, r.bottom - inset]
        for (const x of xs) {
            for (const y of ys) {
                const onTop = document.elementFromPoint(x, y)
                if (onTop && !host.contains(onTop)) {
                    return true
                }
            }
        }
        return false
    }

    syncOverlay () {
        const parked = this.gestures.size > 0 || this.isCovered()
        if (parked === this.overlayParked) {
            return
        }
        if (parked) {
            remote.getCurrentWebContents().focus()
            if (this.gestures.size > 0) {
                this.host?.focus()
            }
        }
        this.overlayParked = parked
        this.updateBounds()
        if (!parked) {
            this.focusView()
        }
    }

    createView () {
        if (this.viewCreated || !this.host) {
            return
        }
        this.win = remote.getCurrentWindow()
        const WebContentsView = remote.getBuiltin('WebContentsView')
        const ignoreCertificates = this.ignoreCertificateErrors()
        const partition = webSessionPartition(ignoreCertificates)
        this.createdIgnoreCertificates = ignoreCertificates
        this.view = new WebContentsView({
            webPreferences: {
                partition,
                contextIsolation: true,
                sandbox: true,
            },
        })
        this.win.contentView.addChildView(this.view)
        this.attached = true
        this.viewCreated = true

        const wc = this.view.webContents
        this.bindViewEvents(wc)
        attachAutofillHooks(this)
        if (ignoreCertificates) {
            installCertificateVerifyProc(wc, partition)
        }

        wc.loadURL(this.url).catch(() => { /* handled via did-fail-load */ })

        this.startBoundsWatch()
        this.updateBounds()
        this.applyViewVisibility()
    }

    bindViewEvents (wc) {
        wc.on('did-navigate', (_e, url) => this.zone.run(() => this.onNavigated(url)))
        wc.on('did-navigate-in-page', (_e, url) => this.zone.run(() => this.onNavigated(url)))
        wc.on('page-title-updated', (_e, title) => this.zone.run(() => this.applyTitlePolicy(title)))
        wc.on('did-start-loading', () => this.zone.run(() => {
            this.clearLoadError()
            this.findSearchedQuery = ''
            this.findStatus = ''
        }))
        wc.on('did-stop-loading', () => {
            if (this.findVisible && this.findQuery.trim()) {
                this.zone.run(() => {
                    this.findSearchedQuery = ''
                    this.runFind(true)
                })
            }
        })
        wc.on('did-fail-load', (_e, errorCode, errorDescription, validatedURL, isMainFrame) => {
            if (errorCode === -3 || !isMainFrame) {
                return
            }
            this.zone.run(() => {
                this.certificateError = isCertificateError(errorCode, errorDescription)
                this.loadError = `Failed to load ${validatedURL || this.url}: ${errorDescription} (${errorCode})`
                this.applyViewVisibility()
            })
        })
        wc.on('before-input-event', (event, input) => this.onBeforeInput(event, input))
        wc.on('focus', () => {
            this.viewFocused = true
            this.blurOwnInputs()
            this.claimPaneFocus()
        })
        wc.on('blur', () => {
            this.viewFocused = false
            this.forwardedKeys.clear()
        })
        wc.setWindowOpenHandler(({ url }) => {
            if (/^https?:\/\//i.test(url)) {
                this.zone.run(() => this.app.openNewTab({
                    type: WebTabComponent,
                    inputs: {
                        url,
                        showAddressBar: this.showAddressBar,
                        webProfile: {
                            options: {
                                ignoreCertificateErrors: this.ignoreCertificateErrors(),
                            },
                        },
                    },
                }))
            }
            return { action: 'deny' }
        })
    }

    onBeforeInput (event, input) {
        if (input.type === 'keyDown') {
            const key = (input.key || '').toLowerCase()
            if ((input.control || input.meta) && !input.alt && key === 'f') {
                event.preventDefault()
                this.zone.run(() => this.openFind())
                return
            }
            if (key === 'f3') {
                event.preventDefault()
                this.zone.run(() => {
                    if (!this.findVisible) {
                        this.openFind()
                    }
                    this.runFind(!input.shift)
                })
                return
            }
            if (key === 'escape' && this.findVisible) {
                event.preventDefault()
                this.zone.run(() => this.closeFind())
                return
            }
            if (key === 'f5' || ((input.control || input.meta) && key === 'r')) {
                this.zone.run(() => this.reload())
                return
            }
        }
        this.forwardToHotkeys(event, input)
    }

    destroyView () {
        this.stopBoundsWatch()
        this.lastBounds = ''
        this.resetFind()
        if (this.view && this.attached) {
            try {
                this.win?.contentView.removeChildView(this.view)
            } catch { /* window already gone */ }
            try {
                this.view.webContents.close()
            } catch { /* already closed */ }
        }
        this.attached = false
        this.view = undefined
        this.win = undefined
        this.gestures.clear()
        this.overlayParked = false
        this.viewFocused = false
        this.claimingPaneFocus = false
        this.forwardedKeys.clear()
        this.viewCreated = false
        this.createdIgnoreCertificates = null
    }

    forwardable (input) {
        return MODIFIER_KEYS.includes(input.key) || FUNCTION_KEY.test(input.key)
            || input.control || input.alt || input.meta
    }

    forwardToHotkeys (event, input) {
        const isDown = input.type === 'keyDown'
        if (isDown) {
            if (!this.forwardable(input)) {
                return
            }
            this.forwardedKeys.add(input.code)
        } else if (input.type === 'keyUp') {
            if (!this.forwardedKeys.delete(input.code)) {
                return
            }
        } else {
            return
        }
        this.hotkeys.pushKeyEvent(isDown ? 'keydown' : 'keyup', {
            ctrlKey: input.control,
            metaKey: input.meta,
            altKey: input.alt,
            shiftKey: input.shift,
            key: input.key,
            code: input.code,
            repeat: input.isAutoRepeat,
            timeStamp: performance.now(),
        })
        if (this.hotkeys.matchActiveHotkey(true) !== null) {
            event.preventDefault()
        }
    }

    onNavigated (url) {
        this.addressBarValue = url
        this.url = url
        this.findSearchedQuery = ''
        this.findStatus = ''
        this.recoveryStateChangedHint.next()
    }

    clearLoadError () {
        if (this.loadError === null) {
            return
        }
        this.loadError = null
        this.certificateError = false
        this.applyViewVisibility()
    }

    startBoundsWatch () {
        if (this.boundsWatch) {
            return
        }
        this.zone.runOutsideAngular(() => {
            const tick = () => {
                this.boundsWatch = requestAnimationFrame(tick)
                const now = performance.now()
                if (now - this.lastCoverageCheck >= COVERAGE_INTERVAL) {
                    this.lastCoverageCheck = now
                    this.syncOverlay()
                }
                this.updateBounds()
            }
            this.boundsWatch = requestAnimationFrame(tick)
        })
    }

    stopBoundsWatch () {
        cancelAnimationFrame(this.boundsWatch)
        this.boundsWatch = 0
    }

    updateBounds () {
        if (!this.view || !this.host) {
            return
        }
        const r = this.host.getBoundingClientRect()
        const key = `${r.left} ${r.top} ${r.width} ${r.height} ${this.overlayParked}`
        if (key === this.lastBounds) {
            return
        }
        this.lastBounds = key
        const z = remote.getCurrentWebContents().getZoomFactor()
        const width = Math.round(r.width * z)
        const x = this.overlayParked ? -width - 1000 : Math.round(r.left * z)
        this.view.setBounds({
            x,
            y: Math.round(r.top * z),
            width,
            height: Math.round(r.height * z),
        })
    }

    setVisible (visible) {
        this.visible = visible
        this.syncOverlay()
        if (visible && this.view) {
            this.startBoundsWatch()
        } else {
            this.stopBoundsWatch()
        }
        this.applyViewVisibility()
    }

    applyViewVisibility () {
        if (!this.view) {
            return
        }
        const show = this.visible && !this.loadError
        this.view.setVisible(show)
        if (show) {
            this.updateBounds()
        }
    }
}

Component({
    selector: 'web-profile-tab',
    template: TEMPLATE,
    styles: [STYLES],
})(WebTabComponent)

/**
 * Restores web tabs saved in the previous session. Only the URL, the address
 * bar preference and the certificate policy are stored; credentials are looked
 * up again from the saved profile when the page loads.
 */
class WebTabRecoveryProvider extends TabRecoveryProvider {
    async applicableTo (token) {
        return token.type === 'web-profile-tab'
    }

    async recover (token) {
        return {
            type: WebTabComponent,
            inputs: {
                url: token.url,
                showAddressBar: token.showAddressBar !== false,
                disableDynamicTitle: token.disableDynamicTitle !== false,
                webProfile: {
                    name: token.name || '',
                    disableDynamicTitle: token.disableDynamicTitle !== false,
                    options: {
                        ignoreCertificateErrors: token.ignoreCertificateErrors === true,
                    },
                },
            },
        }
    }
}

Injectable()(WebTabRecoveryProvider)

module.exports = {
    WebTabComponent,
    WebTabRecoveryProvider,
}
