'use strict'

/**
 * Tabby web profiles
 *
 * Lets a web page be saved as a Tabby connection profile and optionally
 * autofills a saved username/password into the page's login form.
 *
 * The browser tab is implemented inside this plugin on top of Electron's
 * WebContentsView.
 */

const { WebProfilesModule } = require('./lib/plugin')
const { WebTabComponent } = require('./lib/webTab')

module.exports = {
    default: WebProfilesModule,
    WebProfilesModule,
    WebTabComponent,
}
