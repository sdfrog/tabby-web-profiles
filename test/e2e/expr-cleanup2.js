(async () => {
  try {
    const d = window.__tabbyWebProfiles

    const isTestProfile = p => {
      const url = p?.options?.url || ''
      return url.indexOf('8123') !== -1 || url.indexOf('8443') !== -1
    }

    for (const p of (await d.profiles.getProfiles()).filter(x =>
      x.type === 'web' && !x.isBuiltin && isTestProfile(x))) {
      await d.profiles.deleteProfile(p)
    }

    const isTest = t => {
      const all = (typeof t.getAllTabs === 'function') ? t.getAllTabs() : [t]
      return all.some(x => x && typeof x.url === 'string' && x.url.indexOf('8123') !== -1)
    }
    const targets = (d.app.tabs || []).filter(isTest)
    targets.forEach(t => {
      try {
        d.app.closeTab(t)
      } catch { /* already closing */ }
    })

    const store = d.config.store
    const removedKeys = []
    if (store.webProfiles && Object.keys(store.webProfiles).length === 0) {
      delete store.webProfiles
      removedKeys.push('webProfiles')
    }
    if (store.browser && Object.keys(store.browser).length === 0) {
      delete store.browser
      removedKeys.push('browser')
    }
    await d.config.save()

    await new Promise(r => setTimeout(r, 1000))

    const remainingWeb = (await d.profiles.getProfiles())
      .filter(p => p.type === 'web')
      .map(p => ({ name: p.name, template: !!p.isTemplate }))
    const remainingTabs = []
    const walk = t => {
      if (!t) return
      if (typeof t.getAllTabs === 'function') {
        t.getAllTabs().forEach(walk)
        return
      }
      remainingTabs.push(t.url || t.constructor.name)
    }
    ;(d.app.tabs || []).forEach(walk)

    return JSON.stringify({
      removedConfigKeys: removedKeys,
      remainingWebProfiles: remainingWeb,
      remainingTabs,
    })
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
