(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const { TabRecoveryProvider } = window.nodeRequire('tabby-core')
    const remote = window.nodeRequire('@electron/remote')
    const appRef = d.injector.get(ApplicationRef)
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const names = ['Cert profile off', 'Cert profile on', 'Cert profile recovered', 'Cert http profile']
    const out = {}

    const cleanupProfiles = async () => {
      for (const p of (await d.profiles.getProfiles()).filter(x => names.includes(x.name))) {
        await d.profiles.deleteProfile(p)
      }
      await d.config.save()
    }
    const selectWrapper = tab => {
      const w = (d.app.tabs || []).find(t =>
        typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
      if (w) {
        d.app.selectTab(w)
      }
    }
    const waitFor = async (fn, ms = 25000) => {
      const started = Date.now()
      while (Date.now() - started < ms) {
        appRef.tick()
        const v = await fn()
        if (v) {
          return v
        }
        await sleep(250)
      }
      return null
    }
    const pageText = async tab => {
      try {
        return await tab.view.webContents.executeJavaScript(
          "document.getElementById('loaded') ? document.getElementById('loaded').textContent : (document.body ? document.body.innerText.slice(0,120) : '')")
      } catch {
        return ''
      }
    }
    const openProfile = async profile => {
      const tab = d.app.openNewTab(await d.provider.getNewTabParameters(profile))
      await sleep(600)
      selectWrapper(tab)
      await waitFor(() => tab.view)
      return tab
    }
    const profileByName = async name => (await d.profiles.getProfiles()).find(p => p.name === name)
    const makeProfile = async (name, options) => {
      await d.profiles.newProfile({
        type: 'web',
        name,
        icon: 'fas fa-globe',
        options,
      })
      await d.config.save()
      return profileByName(name)
    }

    await cleanupProfiles()
    window.localStorage.removeItem('tabsRecovery')

    // 1. A profile without the option must fail and show the hint, without an
    // "Open settings" shortcut.
    const offProfile = await makeProfile('Cert profile off', {
      url: 'https://127.0.0.1:8443/',
      showAddressBar: true,
      ignoreCertificateErrors: false,
    })
    const offTab = await openProfile(offProfile)
    await waitFor(() => offTab.loadError)
    const offRoot = offTab.elementRef.nativeElement
    const buttons = Array.from(offRoot.querySelectorAll('.load-error-actions button'))
      .map(b => b.textContent.trim())
    out.offProfile = {
      loadError: offTab.loadError,
      certificateError: offTab.certificateError,
      hint: offRoot.querySelector('.load-error-hint')?.textContent.replace(/\s+/g, ' ').trim(),
      buttons,
      hasOpenSettings: buttons.some(b => b === 'Open settings'),
      createdIgnore: offTab.createdIgnoreCertificates,
    }

    // 2. Toggle the option on the profile in config while the tab shows the
    // error: the tab should refresh the option and reconnect automatically.
    const offConfig = (d.config.store.profiles || []).find(p => p.id === offProfile.id)
    offConfig.options.ignoreCertificateErrors = true
    await d.config.save()
    selectWrapper(offTab)
    const offLoaded = await waitFor(async () => {
      const t = await pageText(offTab)
      return t && t.indexOf('Self-signed') !== -1 ? t : null
    })
    out.afterProfileToggle = {
      text: offLoaded,
      loadError: offTab.loadError,
      certificateError: offTab.certificateError,
      createdIgnore: offTab.createdIgnoreCertificates,
    }
    offTab.destroy()
    await sleep(400)

    // 3. A profile with the option enabled loads right away.
    const onProfile = await makeProfile('Cert profile on', {
      url: 'https://127.0.0.1:8443/',
      showAddressBar: true,
      ignoreCertificateErrors: true,
    })
    const onTab = await openProfile(onProfile)
    const onText = await waitFor(async () => {
      const t = await pageText(onTab)
      return t && t.indexOf('Self-signed') !== -1 ? t : null
    })
    out.onProfile = {
      text: onText,
      loadError: onTab.loadError,
      certificateError: onTab.certificateError,
      createdIgnore: onTab.createdIgnoreCertificates,
    }

    // 3b. Disabling the option for an already open tab recreates the view in
    // the verifying session, so the page is rejected again.
    const onConfig = (d.config.store.profiles || []).find(p => p.id === onProfile.id)
    onConfig.options.ignoreCertificateErrors = false
    await d.config.save()
    const offAgain = await waitFor(() => onTab.certificateError)
    out.afterDisableOnOpenTab = {
      certificateError: !!offAgain,
      loadError: onTab.loadError,
      createdIgnore: onTab.createdIgnoreCertificates,
    }

    // 3c. Enabling it again recovers the page without reopening the tab.
    onConfig.options.ignoreCertificateErrors = true
    await d.config.save()
    const onAgain = await waitFor(async () => {
      const t = await pageText(onTab)
      return t && t.indexOf('Self-signed') !== -1 ? t : null
    })
    out.afterEnableOnOpenTab = {
      text: onAgain,
      loadError: onTab.loadError,
      certificateError: onTab.certificateError,
      createdIgnore: onTab.createdIgnoreCertificates,
    }

    // 4. Recovery keeps the certificate policy.
    const token = await onTab.getRecoveryToken()
    const recoveryProviders = d.injector.get(TabRecoveryProvider)
    const recovery = (Array.isArray(recoveryProviders) ? recoveryProviders : [recoveryProviders])
      .find(p => p && p.constructor && p.constructor.name === 'WebTabRecoveryProvider')
    const recoveredParams = recovery ? await recovery.recover(token) : null
    const recoveredTab = recoveredParams
      ? d.app.openNewTab(recoveredParams)
      : null
    if (recoveredTab) {
      await sleep(600)
      selectWrapper(recoveredTab)
      await waitFor(() => recoveredTab.view)
    }
    const recoveredText = recoveredTab
      ? await waitFor(async () => {
        const t = await pageText(recoveredTab)
        return t && t.indexOf('Self-signed') !== -1 ? t : null
      })
      : null
    out.recovery = {
      token: token,
      recovered: recoveredText,
      loadError: recoveredTab?.loadError,
      createdIgnore: recoveredTab?.createdIgnoreCertificates,
    }
    if (recoveredTab) {
      recoveredTab.destroy()
    }

    // 5. Plain HTTP autofill must keep working.
    const httpProfile = await makeProfile('Cert http profile', {
      url: 'http://127.0.0.1:8123/login?case=certprofile',
      username: 'profile@example.com',
      password: 'profile-pass',
      autofill: true,
      showAddressBar: true,
    })
    const httpTab = await openProfile(httpProfile)
    out.autofill = await waitFor(async () => {
      try {
        const raw = await httpTab.view.webContents.executeJavaScript(
          "JSON.stringify({u:(document.querySelector('input[name=username]')||{}).value||'',p:(document.querySelector('input[name=password]')||{}).value||''})")
        const f = JSON.parse(raw)
        return (f.u || f.p) ? f : null
      } catch {
        return null
      }
    })

    // 6. Tabby's own session must still reject the certificate.
    const W = remote.getBuiltin('WebContentsView')
    const win = remote.getCurrentWindow()
    const probe = new W({ webPreferences: {} })
    win.contentView.addChildView(probe)
    try {
      await probe.webContents.loadURL('https://127.0.0.1:8443/')
      out.defaultSession = { loaded: true, url: probe.webContents.getURL() }
    } catch (e) {
      out.defaultSession = { loaded: false, error: String(e) }
    } finally {
      try { win.contentView.removeChildView(probe) } catch { /* ignore */ }
      try { probe.webContents.close() } catch { /* ignore */ }
    }

    // 7. No global webProfiles option remains.
    out.globalDefaults = !!d.config.getDefaults().webProfiles

    // 8. Cleanup.
    onTab.destroy()
    httpTab.destroy()
    await sleep(500)
    out.closed = { off: !offTab.view, on: !onTab.view, http: !httpTab.view }
    await cleanupProfiles()
    window.localStorage.removeItem('tabsRecovery')

    return JSON.stringify(out)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
