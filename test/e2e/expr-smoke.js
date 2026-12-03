(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const appRef = d.injector.get(ApplicationRef)
    const url = 'http://127.0.0.1:8123/login?case=smoke'

    await d.profiles.newProfile({
      type: 'web',
      name: 'Smoke test',
      icon: 'fas fa-globe',
      options: {
        url,
        username: 'smoke@example.com',
        password: 'smoke-pass',
        autofill: true,
        autoSubmit: false,
        showAddressBar: false,
      },
    })
    await d.config.save()

    const profile = (await d.profiles.getProfiles()).find(p => p.name === 'Smoke test')

    const params = await d.provider.getNewTabParameters(profile)
    const tab = d.app.openNewTab(params)

    await new Promise(r => setTimeout(r, 600))
    appRef.tick()

    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    } else if ((d.app.tabs || []).includes(tab)) {
      d.app.selectTab(tab)
    }

    const result = {
      params: {
        type: params.type && params.type.name,
        url: params.inputs.url,
        chromeless: params.inputs.chromeless,
        hasProfile: !!params.inputs.webProfile,
        profilePassword: params.inputs.webProfile && params.inputs.webProfile.options.password,
      },
      viewCreated: false,
      filled: null,
      json: null,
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
    result.filled = !!(result.json && result.json.u && result.json.p)

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Smoke test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.config.save()

    const remaining = (await d.profiles.getProfiles())
      .filter(p => p.type === 'web' && !p.isBuiltin)
      .map(p => p.name)
    result.remainingCustomProfiles = remaining

    return JSON.stringify(result)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
