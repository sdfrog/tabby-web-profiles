(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const { TabRecoveryService } = window.nodeRequire('tabby-core')
    const appRef = d.injector.get(ApplicationRef)
    const tabs = []
    const sleep = ms => new Promise(r => setTimeout(r, ms))

    async function makeProfile (name, options, extra = {}) {
      for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
        await d.profiles.deleteProfile(p)
      }
      await d.profiles.newProfile({
        type: 'web',
        name,
        icon: 'fas fa-globe',
        ...extra,
        options,
      })
      await d.config.save()
      return (await d.profiles.getProfiles()).find(p => p.name === name)
    }

    async function openProfile (profile) {
      const tab = d.app.openNewTab(await d.provider.getNewTabParameters(profile))
      tabs.push(tab)
      await sleep(600)
      const wrapper = (d.app.tabs || []).find(t =>
        typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
      if (wrapper) {
        d.app.selectTab(wrapper)
      }
      for (let i = 0; i < 40 && !tab.view; i++) {
        await sleep(250)
        appRef.tick()
      }
      await sleep(1500)
      appRef.tick()
      return tab
    }

    const result = {}

    // 1. New profiles should default to a stable title.
    const defaultProfile = await makeProfile('Title default', {
      url: 'http://127.0.0.1:8123/login?case=title-default',
      showAddressBar: false,
    })
    result.defaultOption = d.profiles.getConfigProxyForProfile(defaultProfile).disableDynamicTitle
    const defaultTab = await openProfile(defaultProfile)
    result.default = {
      title: defaultTab.title,
      pageTitle: await defaultTab.view.webContents.executeJavaScript('document.title'),
    }

    // 2. Explicitly enabled: the tab keeps the profile name.
    const staticProfile = await makeProfile('Static title', {
      url: 'http://127.0.0.1:8123/login?case=title-static',
      showAddressBar: false,
    }, { disableDynamicTitle: true })
    const staticTab = await openProfile(staticProfile)
    result.static = {
      title: staticTab.title,
      pageTitle: await staticTab.view.webContents.executeJavaScript('document.title'),
    }
    staticTab.open('http://127.0.0.1:8123/spa?case=title-static2')
    await sleep(2500)
    appRef.tick()
    result.staticAfterNavigate = {
      title: staticTab.title,
      pageTitle: await staticTab.view.webContents.executeJavaScript('document.title'),
    }

    // 3. Disabled: the tab follows the page title.
    const dynamicProfile = await makeProfile('Dynamic title', {
      url: 'http://127.0.0.1:8123/login?case=title-dynamic',
      showAddressBar: false,
    }, { disableDynamicTitle: false })
    const dynamicTab = await openProfile(dynamicProfile)
    result.dynamic = {
      title: dynamicTab.title,
      pageTitle: await dynamicTab.view.webContents.executeJavaScript('document.title'),
    }

    // 4. Recovery keeps the title policy and the profile name.
    const recovery = d.injector.get(TabRecoveryService)
    const token = await recovery.getFullRecoveryToken(staticTab, { includeState: true })
    const recovered = await recovery.recoverTab(token)
    result.recoveryToken = {
      name: token.name,
      disableDynamicTitle: token.disableDynamicTitle,
    }
    const recoveredTab = d.app.openNewTab(recovered)
    tabs.push(recoveredTab)
    await sleep(600)
    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(recoveredTab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    }
    for (let i = 0; i < 40 && !recoveredTab.view; i++) {
      await sleep(250)
      appRef.tick()
    }
    await sleep(1500)
    appRef.tick()
    result.recovered = {
      title: recoveredTab.title,
      pageTitle: await recoveredTab.view.webContents.executeJavaScript('document.title'),
    }

    // 5. A dynamic-title profile keeps following the page after recovery.
    const dynamicToken = await recovery.getFullRecoveryToken(dynamicTab, { includeState: true })
    result.dynamicRecoveryToken = {
      name: dynamicToken.name,
      disableDynamicTitle: dynamicToken.disableDynamicTitle,
    }
    const dynamicRecovered = await recovery.recoverTab(dynamicToken)
    const dynamicRecoveredTab = d.app.openNewTab(dynamicRecovered)
    tabs.push(dynamicRecoveredTab)
    await sleep(600)
    const dynamicWrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(dynamicRecoveredTab))
    if (dynamicWrapper) {
      d.app.selectTab(dynamicWrapper)
    }
    for (let i = 0; i < 40 && !dynamicRecoveredTab.view; i++) {
      await sleep(250)
      appRef.tick()
    }
    await sleep(1500)
    appRef.tick()
    result.dynamicRecovered = {
      title: dynamicRecoveredTab.title,
      pageTitle: await dynamicRecoveredTab.view.webContents.executeJavaScript('document.title'),
    }

    for (const tab of tabs) {
      try {
        tab.destroy()
      } catch { /* already closed */ }
    }
    await sleep(300)
    for (const name of ['Title default', 'Static title', 'Dynamic title']) {
      for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
        await d.profiles.deleteProfile(p)
      }
    }
    await d.config.save()

    return JSON.stringify(result)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
