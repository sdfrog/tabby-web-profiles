(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const { WebTabComponent } = window.nodeRequire('tabby-web-profiles/lib/webTab')
    const appRef = d.injector.get(ApplicationRef)
    const tabs = []

    async function openTab (url) {
      const tab = d.app.openNewTab({
        type: WebTabComponent,
        inputs: { url, showAddressBar: false },
      })
      tabs.push(tab)
      await new Promise(r => setTimeout(r, 500))
      const wrapper = (d.app.tabs || []).find(t =>
        typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
      if (wrapper) {
        d.app.selectTab(wrapper)
      }
      for (let i = 0; i < 40 && !tab.view; i++) {
        await new Promise(r => setTimeout(r, 250))
        appRef.tick()
      }
      await new Promise(r => setTimeout(r, 1500))
      appRef.tick()
      return tab
    }

    async function formValues (tab) {
      const json = await tab.view.webContents.executeJavaScript(
        "JSON.stringify({u:(document.querySelector('input[name=username]')||{}).value||''," +
        "p:(document.querySelector('input[name=password]')||{}).value||''})")
      return JSON.parse(json)
    }

    async function probes () {
      const res = await fetch('http://127.0.0.1:8123/status')
      return (await res.json()).probes || {}
    }

    async function makeProfile (name, options) {
      for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
        await d.profiles.deleteProfile(p)
      }
      await d.profiles.newProfile({
        type: 'web',
        name,
        icon: 'fas fa-globe',
        options,
      })
      await d.config.save()
      return (await d.profiles.getProfiles()).find(p => p.name === name)
    }

    const result = {}

    // 1. URL matching: a plain tab (no webProfile input) is autofilled from a
    // saved profile whose URL matches the page.
    await makeProfile('Autofill URL match', {
      url: 'http://127.0.0.1:8123/login?case=plain2',
      username: 'matched@example.com',
      password: 'matched-pass',
      useVault: false,
      autofill: true,
      showAddressBar: false,
    })
    const plain = await openTab('http://127.0.0.1:8123/login?case=plain2')
    result.urlMatch = await formValues(plain)

    // 2. Manual command overwrites existing values.
    await plain.view.webContents.executeJavaScript(
      "document.querySelector('input[name=username]').value='old-user';" +
      "document.querySelector('input[name=password]').value='old-pass';'ok'")
    const cm = d.contextMenu
    const notices = []
    const originalNotice = cm.notifications.notice
    const originalError = cm.notifications.error
    cm.notifications.notice = (...args) => notices.push(['notice', ...args])
    cm.notifications.error = (...args) => notices.push(['error', ...args])
    await cm.autofillNow(plain)
    cm.notifications.notice = originalNotice
    cm.notifications.error = originalError
    result.manual = { notices, values: await formValues(plain) }

    // 3. A third-party iframe (localhost inside 127.0.0.1 page) must not
    // receive credentials.
    await makeProfile('Embed third-party', {
      url: 'http://127.0.0.1:8123/embed',
      username: 'eve@example.com',
      password: 'iframe-pass',
      useVault: false,
      autofill: true,
      showAddressBar: false,
    })
    const embed = await openTab('http://127.0.0.1:8123/embed')
    await d.contextMenu.autofillNow(embed)
    await new Promise(r => setTimeout(r, 2500))
    const thirdPartyProbes = await probes()
    result.thirdParty = Object.keys(thirdPartyProbes)
      .filter(k => k.indexOf('localhost') !== -1)
      .map(k => ({ href: k, username: thirdPartyProbes[k].username, password: thirdPartyProbes[k].password }))

    // 4. A same-site iframe (127.0.0.1 inside 127.0.0.1 page) is filled.
    await makeProfile('Embed same-site', {
      url: 'http://127.0.0.1:8123/embed2',
      username: 'same@example.com',
      password: 'same-pass',
      useVault: false,
      autofill: true,
      showAddressBar: false,
    })
    const embed2 = await openTab('http://127.0.0.1:8123/embed2')
    await d.contextMenu.autofillNow(embed2)
    await new Promise(r => setTimeout(r, 2500))
    const sameSiteProbes = await probes()
    result.sameSite = Object.keys(sameSiteProbes)
      .filter(k => k.indexOf('127.0.0.1') !== -1 && k.indexOf('same=1') !== -1)
      .map(k => ({ href: k, username: sameSiteProbes[k].username, password: sameSiteProbes[k].password }))

    // 5. A locked Vault must not prompt during a background page load: the
    // matching profile uses the Vault, but getSecret must not be called.
    await makeProfile('Vault background', {
      url: 'http://127.0.0.1:8123/login?case=vaultbg',
      username: 'vault@example.com',
      password: '',
      useVault: true,
      autofill: true,
      showAddressBar: false,
    })
    const realVault = d.config.vault
    let getSecretCalls = 0
    const fakeVault = {
      isEnabled: () => true,
      isOpen: () => false,
      getSecret: async () => {
        getSecretCalls++
        return { value: 'leaked-from-vault' }
      },
    }
    Object.defineProperty(d.config, 'vault', {
      value: fakeVault,
      configurable: true,
      writable: true,
    })
    try {
      const vaultTab = await openTab('http://127.0.0.1:8123/login?case=vaultbg')
      await new Promise(r => setTimeout(r, 1500))
      result.lockedVault = { getSecretCalls, values: await formValues(vaultTab) }
    } finally {
      if (realVault) {
        Object.defineProperty(d.config, 'vault', {
          value: realVault,
          configurable: true,
          writable: true,
        })
      } else {
        delete d.config.vault
      }
    }

    for (const tab of tabs) {
      try {
        tab.destroy()
      } catch { /* already closed */ }
    }
    await new Promise(r => setTimeout(r, 300))
    for (const name of ['Autofill URL match', 'Embed third-party', 'Embed same-site', 'Vault background']) {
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
