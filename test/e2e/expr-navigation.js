(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const { TabRecoveryService } = window.nodeRequire('tabby-core')
    const appRef = d.injector.get(ApplicationRef)
    const url = 'http://127.0.0.1:8123/login?case=nav'

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Nav test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.profiles.newProfile({
      type: 'web',
      name: 'Nav test',
      icon: 'fas fa-globe',
      options: { url, username: 'nav@example.com', password: 'nav-pass', showAddressBar: true },
    })
    await d.config.save()

    const profile = (await d.profiles.getProfiles()).find(p => p.name === 'Nav test')
    const tab = d.app.openNewTab(await d.provider.getNewTabParameters(profile))
    await new Promise(r => setTimeout(r, 600))
    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    }
    for (let i = 0; i < 40 && !tab.view; i++) {
      await new Promise(r => setTimeout(r, 250))
      appRef.tick()
    }
    await new Promise(r => setTimeout(r, 1200))
    appRef.tick()

    const host = tab.elementRef.nativeElement
    const input = host.querySelector('input.address-bar')
    const result = {
      initialAddress: input ? input.value : null,
      initialUrl: tab.url,
    }

    input.value = 'http://127.0.0.1:8123/spa?case=nav2'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise(r => setTimeout(r, 200))
    appRef.tick()
    tab.navigate()
    await new Promise(r => setTimeout(r, 2500))
    appRef.tick()

    result.afterNavigate = {
      url: tab.url,
      address: input ? input.value : null,
      pageTitle: tab.title,
      pageHref: await tab.view.webContents.executeJavaScript('location.href'),
    }

    tab.goBack()
    await new Promise(r => setTimeout(r, 2500))
    appRef.tick()
    result.afterBack = {
      url: tab.url,
      address: input ? input.value : null,
    }

    const recovery = d.injector.get(TabRecoveryService)
    const token = await recovery.getFullRecoveryToken(tab, { includeState: true })
    const recovered = await recovery.recoverTab(token)
    result.recovery = {
      tokenType: token && token.type,
      tokenUrl: token && token.url,
      tokenShowAddressBar: token && token.showAddressBar,
      recoveredType: recovered && recovered.type && recovered.type.name,
      recoveredUrl: recovered && recovered.inputs && recovered.inputs.url,
      recoveredShowAddressBar: recovered && recovered.inputs && recovered.inputs.showAddressBar,
    }

    tab.destroy()
    await new Promise(r => setTimeout(r, 300))
    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Nav test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.config.save()

    return JSON.stringify(result)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
