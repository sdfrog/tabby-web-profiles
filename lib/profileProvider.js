'use strict'

const { inject } = require('@angular/core')
const {
    ProfileProvider,
    AppService,
    ConfigService,
    VaultService,
    NotificationsService,
} = require('tabby-core')

const {
    DEFAULTS,
    normalizeOptions,
    normalizeUrl,
    suggestedNameForUrl,
    vaultKeyFor,
} = require('./options')
const { profileUsesStaticTitle } = require('./titlePolicy')
const {
    isVaultEnabled,
    isVaultOpen,
    readVaultPassword,
    removeVaultPassword,
} = require('./vault')
const { WebProfileSettingsComponent } = require('./settingsComponent')
const { WebTabComponent } = require('./webTab')
const { expose } = require('./debug')

class WebProfileProvider extends ProfileProvider {
    constructor () {
        super()

        this.id = 'web'
        this.name = 'Web page'
        this.settingsComponent = WebProfileSettingsComponent
        this.configDefaults = {
            options: { ...DEFAULTS },
            // Web tabs default to a stable tab title (the profile name) instead
            // of following the page's <title>. Users can turn this off per
            // profile with "Disable dynamic tab title".
            disableDynamicTitle: true,
        }

        this.app = inject(AppService)
        this.config = inject(ConfigService)
        this.vault = inject(VaultService)
        this.notifications = inject(NotificationsService)

        expose('provider', this)
    }

    /**
     * A template profile makes "Settings -> Profiles -> New profile" offer
     * "Web page" as a starting point. Templates are hidden from the profile
     * selector itself.
     */
    async getBuiltinProfiles () {
        return [
            {
                id: 'web:template',
                type: 'web',
                name: 'Web page',
                icon: 'fas fa-globe',
                isBuiltin: true,
                isTemplate: true,
                weight: -1,
                disableDynamicTitle: true,
                options: {
                    ...DEFAULTS,
                },
            },
        ]
    }

    async getNewTabParameters (profile) {
        const options = normalizeOptions(profile)
        let password = options.password || ''

        if (!password && options.useVault) {
            // Opening a profile is an explicit user action, so asking for the
            // Vault passphrase here is expected.
            password = await readVaultPassword(this.vault, options, true)
        }

        // Keep everything the autofill code needs on the tab. The password is
        // only kept in memory for this tab; the profile in config.yaml stays
        // free of plaintext when the Vault is used.
        const webProfile = {
            id: profile.id,
            type: 'web',
            name: profile.name || '',
            // A missing value means the provider default (enabled).
            disableDynamicTitle: profileUsesStaticTitle(profile),
            options: {
                ...options,
                password,
                useVault: false,
            },
        }

        return {
            type: WebTabComponent,
            inputs: {
                url: normalizeUrl(options.url),
                showAddressBar: options.showAddressBar !== false,
                disableDynamicTitle: webProfile.disableDynamicTitle,
                webProfile,
            },
        }
    }

    getSuggestedName (profile) {
        return suggestedNameForUrl(profile.options?.url)
    }

    getDescription (profile) {
        const options = normalizeOptions(profile)
        if (!options.url) {
            return options.username ? `Not configured (${options.username})` : 'Not configured'
        }
        let host = options.url
        try {
            host = new URL(normalizeUrl(options.url)).host || options.url
        } catch { /* keep the raw value */ }
        return options.username ? `${host} — ${options.username}` : host
    }

    /**
     * Remove the Vault secret when the profile is deleted, unless another web
     * profile still uses the same origin/username pair.
     */
    async deleteProfile (profile) {
        if (!isVaultEnabled(this.vault) || !isVaultOpen(this.vault)) {
            return
        }

        const key = vaultKeyFor(normalizeOptions(profile))
        if (!key.origin) {
            return
        }

        const shared = (this.config.store.profiles ?? []).some(other => {
            if (!other || other.type !== 'web' || other.id === profile.id) {
                return false
            }
            const otherKey = vaultKeyFor(normalizeOptions(other))
            return otherKey.origin === key.origin && otherKey.username === key.username
        })
        if (shared) {
            return
        }

        try {
            await removeVaultPassword(this.vault, normalizeOptions(profile))
        } catch (e) {
            console.warn('[tabby-web-profiles] Could not remove Vault secret', e)
        }
    }
}

module.exports = {
    WebProfileProvider,
}
