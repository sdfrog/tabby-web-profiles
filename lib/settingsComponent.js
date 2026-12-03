'use strict'

const { Component, inject } = require('@angular/core')
const { VaultService, NotificationsService } = require('tabby-core')
const {
    isVaultEnabled,
    isVaultOpen,
    isVaultCancelled,
    saveVaultPassword,
    removeVaultPassword,
} = require('./vault')

const TEMPLATE = `
<div class="mb-3">
    <label class="form-label">URL</label>
    <input
        type="text"
        class="form-control"
        autocomplete="off"
        [(ngModel)]="profile.options.url"
        placeholder="https://example.com"
    >
    <div class="form-text">The page this profile opens. A deep link is fine.</div>
</div>

<div class="row">
    <div class="col-12 col-md-6 mb-3">
        <label class="form-label">Username</label>
        <input
            type="text"
            class="form-control"
            autocomplete="off"
            [(ngModel)]="profile.options.username"
        >
    </div>
    <div class="col-12 col-md-6 mb-3">
        <label class="form-label">Password</label>
        <input
            type="password"
            class="form-control"
            autocomplete="new-password"
            [(ngModel)]="profile.options.password"
            [placeholder]="profile.options.useVault ? 'Stored in the Tabby Vault' : ''"
        >
    </div>
</div>

<div class="form-line">
    <div class="header">
        <div class="title">Autofill the login form</div>
        <div class="description">Fill the username and password when the page loads</div>
    </div>
    <toggle [(ngModel)]="profile.options.autofill"></toggle>
</div>

<div class="form-line">
    <div class="header">
        <div class="title">Ignore invalid TLS certificates</div>
        <div class="description">
            Allow this profile to open pages with expired, self-signed or otherwise untrusted certificates.
            Only enable it for resources you trust.
        </div>
    </div>
    <toggle [(ngModel)]="profile.options.ignoreCertificateErrors"></toggle>
</div>

<div class="form-line">
    <div class="header">
        <div class="title">Store the password in the Tabby Vault</div>
        <div class="description">Keeps it out of the plain-text Tabby config file</div>
    </div>
    <toggle [(ngModel)]="profile.options.useVault" [disabled]="!vaultEnabled"></toggle>
</div>

<div class="form-text mb-2" *ngIf="!vaultEnabled">
    The Tabby Vault is disabled. Enable it under Settings &rarr; Vault to store passwords securely.
</div>
<div class="form-text mb-2" *ngIf="vaultEnabled && !vaultOpen">
    The Vault is locked. You will be asked for its passphrase when the password is saved or used.
</div>

<div class="alert alert-warning py-2" *ngIf="!profile.options.useVault && profile.options.password">
    The password is stored as plain text in Tabby's config file. Enable the Tabby Vault to store it securely.
</div>

<button
    type="button"
    class="btn btn-secondary btn-sm mb-3"
    *ngIf="profile.options.useVault"
    (click)="clearStoredPassword()"
>
    Forget stored password
</button>

<details class="mb-3">
    <summary>Advanced</summary>

    <div class="mt-3">
        <div class="form-line">
            <div class="header">
                <div class="title">Submit the form automatically</div>
                <div class="description">Click the login button after filling the fields</div>
            </div>
            <toggle [(ngModel)]="profile.options.autoSubmit"></toggle>
        </div>

        <div class="form-line">
            <div class="header">
                <div class="title">Show the address bar</div>
                <div class="description">Show a toolbar with back, forward, reload and the address bar above the page</div>
            </div>
            <toggle [(ngModel)]="profile.options.showAddressBar"></toggle>
        </div>

        <div class="mb-3">
            <label class="form-label">Username field selector (optional)</label>
            <input
                type="text"
                class="form-control"
                autocomplete="off"
                [(ngModel)]="profile.options.usernameSelector"
                placeholder="input[name=email]"
            >
        </div>

        <div class="mb-3">
            <label class="form-label">Password field selector (optional)</label>
            <input
                type="text"
                class="form-control"
                autocomplete="off"
                [(ngModel)]="profile.options.passwordSelector"
                placeholder="input[name=password]"
            >
        </div>

        <div class="mb-3">
            <label class="form-label">Submit button selector (optional)</label>
            <input
                type="text"
                class="form-control"
                autocomplete="off"
                [(ngModel)]="profile.options.submitSelector"
                placeholder="button[type=submit]"
            >
        </div>
    </div>
</details>
`

class WebProfileSettingsComponent {
    constructor () {
        this.vault = inject(VaultService)
        this.notifications = inject(NotificationsService)
    }

    get vaultEnabled () {
        return isVaultEnabled(this.vault)
    }

    get vaultOpen () {
        return isVaultOpen(this.vault)
    }

    /**
     * Called by Tabby's EditProfileModalComponent before the profile is
     * written back to the config.
     */
    save () {
        const options = this.profile?.options
        if (!options) {
            return
        }

        const password = options.password || ''
        if (!options.useVault || !password) {
            return
        }

        if (!isVaultEnabled(this.vault)) {
            options.useVault = false
            this.notifications.error(
                'Tabby Vault is disabled',
                'The password will be stored in the Tabby config file instead.',
            )
            return
        }

        // Do not persist the plain-text password. Capture it first, then let
        // the ConfigProxy clean it out of the profile.
        options.password = ''

        saveVaultPassword(this.vault, options, password).then(() => {
            this.notifications.notice('Password saved to the Tabby Vault')
        }).catch(e => {
            if (!isVaultCancelled(e)) {
                this.notifications.error('Could not save the password to the Tabby Vault', String(e))
            }
        })
    }

    async clearStoredPassword () {
        const options = this.profile?.options
        if (!options) {
            return
        }
        if (!isVaultEnabled(this.vault)) {
            this.notifications.error('Tabby Vault is disabled')
            return
        }
        if (!isVaultOpen(this.vault)) {
            this.notifications.error('Unlock the Tabby Vault first')
            return
        }
        try {
            await removeVaultPassword(this.vault, options)
            this.notifications.notice('Stored password removed')
        } catch (e) {
            this.notifications.error('Could not remove the stored password', String(e))
        }
    }
}

Component({
    selector: 'web-profile-settings',
    template: TEMPLATE,
})(WebProfileSettingsComponent)

module.exports = {
    WebProfileSettingsComponent,
    TEMPLATE,
}
