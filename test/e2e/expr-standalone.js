(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const appRef = d.injector.get(ApplicationRef)
    const url = 'http://127.0.0.1:8123/login?case=standalone'

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Standalone test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.profiles.newProfile({
      type: 'web',
      name: 'Standalone test',
      icon: 'fas fa-globe',
      options: {
        url,
        username: 'solo@example.com',
        password: 'solo-pass',
        autofill: true,
        autoSubmit: false,
      },
    })
    await d.config.save()

    const profile = (await d.profiles.getProfiles()).find(p => p.name === 'Standalone test')
    const params = await d.provider.getNewTabParameters(profile)
    const tab = d.app.openNewTab(params)

    const result = {
      paramsType: params.type && params.type.name,
      url: params.inputs.url,
      showAddressBar: params.inputs.showAddressBar,
      hasProfile: !!params.inputs.webProfile,
      viewCreated: false,
      toolbar: null,
      addressBarValue: null,
      autofill: null,
      json: null,
    }

    await new Promise(r => setTimeout(r, 600))
    appRef.tick()

    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    } else if ((d.app.tabs || []).includes(tab)) {
      d.app.selectTab(tab)
    }

    for (let i = 0; i < 80; i++) {
      await new Promise(r => setTimeout(r, 250))
      appRef.tick()
      if (tab.view) {
        result.viewCreated = true
        try {
          const raw = await tab.view.webContents.executeJavaScript(
            "JSON.stringify({u:(document.querySelector('input[name=username]')||{}).value||'',p:(document.querySelector('input[name=password]')||{}).value||'',ready:document.readyState})")
          result.json = JSON.parse(raw)
          if (result.json.u || result.json.p) {
            break
          }
        } catch { /* navigation in progress */ }
      }
    }

    const host = tab.elementRef && tab.elementRef.nativeElement
    const toolbar = host && host.querySelector('.toolbar')
    const addressBar = host && host.querySelector('input.address-bar')
    result.toolbar = !!toolbar
    result.addressBarValue = addressBar ? addressBar.value : null
    result.autofill = !!(result.json && result.json.u && result.json.p)

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Standalone test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.config.save()

    return JSON.stringify(result)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
