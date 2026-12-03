'use strict'

const { inject, Injectable, Injector } = require('@angular/core')
const {
    AppService,
    ConfigService,
    ProfilesService,
    NotificationsService,
    PromptModalComponent,
    CommandProvider,
    TabContextMenuItemProvider,
} = require('tabby-core')
const { NgbModal } = require('@ng-bootstrap/ng-bootstrap')

const { runAutofill, resolveProfile } = require('./autofill')
const { normalizeUrl, suggestedNameForUrl } = require('./options')
const { WebTabComponent } = require('./webTab')
const { expose } = require('./debug')

const GLOBE_ICON = '<i class="fas fa-globe"></i>'

function findBrowserTab (tab) {
    if (!tab) {
        return null
    }
    if (tab instanceof WebTabComponent) {
        return tab
    }
    if (typeof tab.getAllTabs === 'function') {
        return tab.getAllTabs().find(t => t instanceof WebTabComponent) || null
    }
    return null
}

async function promptForValue (ngbModal, prompt, value = '') {
    const modal = ngbModal.open(PromptModalComponent)
    modal.componentInstance.prompt = prompt
    modal.componentInstance.value = value
    const result = await modal.result.catch(() => null)
    return (result?.value ?? '').trim()
}

/**
 * Shared by the command and the tab context menu so both entry points behave
 * identically.
 */
async function saveTabAsProfile (host, tab) {
    const url = normalizeUrl(tab.url)
    if (!url) {
        return null
    }

    const existing = (await host.profiles.getProfiles())
        .find(profile => profile.type === 'web' && normalizeUrl(profile.options?.url) === url)
    if (existing) {
        host.notifications.error(
            'A web profile for this URL already exists',
            existing.name,
        )
        return null
    }

    const name = await promptForValue(
        host.ngbModal,
        'Profile name',
        suggestedNameForUrl(url),
    )
    if (!name) {
        return null
    }

    const profile = await host.profiles.newProfile({
        type: 'web',
        name,
        icon: 'fas fa-globe',
        options: {
            url,
        },
    })
    await host.config.save()
    host.notifications.notice(`Saved web profile "${name}"`)
    return profile ?? null
}

class WebCommandProvider extends CommandProvider {
    constructor () {
        super()
        this.app = inject(AppService)
        this.config = inject(ConfigService)
        this.profiles = inject(ProfilesService)
        this.ngbModal = inject(NgbModal)
        this.notifications = inject(NotificationsService)
        this.injector = inject(Injector)

        expose('app', this.app)
        expose('config', this.config)
        expose('profiles', this.profiles)
        expose('commandProvider', this)
        expose('ngbModal', this.ngbModal)
        expose('injector', this.injector)
    }

    async provide () {
        return [
            {
                id: 'tabby-web-profiles:save-active',
                label: 'Save current page as web profile',
                icon: GLOBE_ICON,
                run: async () => {
                    const tab = findBrowserTab(this.app.activeTab)
                    if (!tab?.url) {
                        this.notifications.error('No web page is open')
                        return
                    }
                    await this.saveTabAsProfile(tab)
                },
            },
        ]
    }

    async saveTabAsProfile (tab) {
        await saveTabAsProfile(this, tab)
    }
}

Injectable()(WebCommandProvider)

class WebContextMenu extends TabContextMenuItemProvider {
    constructor () {
        super()
        this.weight = 5
        this.profiles = inject(ProfilesService)
        this.config = inject(ConfigService)
        this.ngbModal = inject(NgbModal)
        this.notifications = inject(NotificationsService)

        expose('contextMenu', this)
    }

    async getItems (tab) {
        const browserTab = findBrowserTab(tab)
        if (!browserTab?.url) {
            return []
        }

        const items = [
            {
                label: 'Save page as web profile…',
                click: () => this.saveTabAsProfile(browserTab),
            },
        ]

        if (resolveProfile(browserTab)) {
            items.push({
                label: 'Autofill login form',
                click: () => this.autofillNow(browserTab),
            })
        }

        return items
    }

    async saveTabAsProfile (tab) {
        await saveTabAsProfile(this, tab)
    }

    async autofillNow (tab) {
        try {
            const result = await runAutofill(tab, { allowPrompt: true, force: true, awaitResult: true })
            if (!result || result.reason === 'no-profile') {
                this.notifications.error('No saved web profile matches this page')
            } else if (result.reason === 'no-view') {
                this.notifications.error('The page is not ready yet')
            } else if (result.reason === 'no-credentials') {
                this.notifications.error('This profile has no username or password to fill')
            } else if (result.submitted) {
                this.notifications.notice('Login form filled and submitted')
            } else if (result.filled) {
                this.notifications.notice('Login form filled')
            } else if (result.sawField) {
                this.notifications.error('A login form was found, but it could not be filled')
            } else {
                this.notifications.error('No login form was found on this page')
            }
        } catch (e) {
            this.notifications.error('Autofill failed', String(e))
        }
    }
}

Injectable()(WebContextMenu)

module.exports = {
    GLOBE_ICON,
    findBrowserTab,
    promptForValue,
    WebCommandProvider,
    WebContextMenu,
}
