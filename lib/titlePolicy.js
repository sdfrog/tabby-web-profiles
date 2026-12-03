'use strict'

/**
 * Title policy shared by the profile provider, the web tab and the unit tests.
 *
 * Tabby's core profile editor exposes "Disable dynamic tab title" for every
 * profile type. For a web tab it means: keep the profile name instead of
 * following the page's <title>.
 *
 * The value is enabled by default for web profiles. A missing value therefore
 * counts as enabled; only an explicit `false` enables the dynamic title.
 */

function profileUsesStaticTitle (profile) {
    return profile?.disableDynamicTitle !== false
}

/**
 * Resolve the effective policy for a tab.
 *
 * `tabValue` is the tab input that core Tabby passes through (and writes back
 * when saving a recovery token). `webProfile` is the in-memory profile copy
 * the provider put on the tab. Either one saying "static" wins.
 */
function usesStaticTitle (tabValue, webProfile) {
    if (tabValue === true) {
        return true
    }
    if (webProfile) {
        return profileUsesStaticTitle(webProfile)
    }
    return tabValue !== false
}

function staticTitleFor (webProfile) {
    return webProfile?.name || 'Web page'
}

module.exports = {
    profileUsesStaticTitle,
    usesStaticTitle,
    staticTitleFor,
}
