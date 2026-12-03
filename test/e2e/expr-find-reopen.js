(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef, NgZone } = window.nodeRequire('@angular/core')
    const appRef = d.injector.get(ApplicationRef)
    const zone = d.injector.get(NgZone)
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const name = 'Find reopen check'
    const out = {}

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
      await d.profiles.deleteProfile(p)
    }
    await d.profiles.newProfile({
      type: 'web', name, icon: 'fas fa-globe',
      options: { url: 'http://127.0.0.1:8123/find', showAddressBar: true, autofill: false },
    })
    await d.config.save()
    const profile = (await d.profiles.getProfiles()).find(p => p.name === name)
    const tab = d.app.openNewTab(await d.provider.getNewTabParameters(profile))
    await sleep(600)
    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) d.app.selectTab(wrapper)
    for (let i = 0; i < 100 && !tab.view; i++) { appRef.tick(); await sleep(200) }
    for (let i = 0; i < 100; i++) {
      appRef.tick()
      if (await tab.view.webContents.executeJavaScript('document.readyState') === 'complete') break
      await sleep(200)
    }
    await sleep(400)

    const page = code => tab.view.webContents.executeJavaScript(code)
    zone.run(() => tab.openFind())
    await sleep(300)
    const input = tab.elementRef.nativeElement.querySelector('.find-input')
    zone.run(() => {
      input.value = 'alpha'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    for (let i = 0; i < 40 && !tab.findStatus; i++) { appRef.tick(); await sleep(100) }
    out.firstOpen = { status: tab.findStatus }

    // Move to the second match, then close and reopen.
    zone.run(() => tab.runFind(true))
    await sleep(400)
    out.second = { status: tab.findStatus }
    zone.run(() => tab.closeFind())
    await sleep(500)
    out.closed = { visible: tab.findVisible, highlights: await page("CSS.highlights.get('tabby-web-profiles-find') ? CSS.highlights.get('tabby-web-profiles-find').size : 0") }
    zone.run(() => tab.openFind())
    for (let i = 0; i < 40 && !tab.findStatus; i++) { appRef.tick(); await sleep(100) }
    out.reopened = {
      status: tab.findStatus,
      visible: tab.findVisible,
      query: tab.findQuery,
      highlights: await page("CSS.highlights.get('tabby-web-profiles-find').size"),
    }

    // Ctrl+F again while the bar is open must not advance the match.
    tab.view.webContents.focus()
    await sleep(200)
    tab.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['control'] })
    tab.view.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['control'] })
    await sleep(500)
    appRef.tick()
    out.ctrlFAgain = { status: tab.findStatus, visible: tab.findVisible }

    // Escape pressed in the page closes the bar.
    tab.view.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
    tab.view.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
    await sleep(500)
    appRef.tick()
    out.escapeFromPage = {
      visible: tab.findVisible,
      highlights: await page("CSS.highlights.get('tabby-web-profiles-find') ? CSS.highlights.get('tabby-web-profiles-find').size : 0"),
    }

    // Search survives a reload: bar stays open and re-runs.
    zone.run(() => tab.openFind())
    await sleep(300)
    tab.view.webContents.reload()
    for (let i = 0; i < 100; i++) {
      appRef.tick()
      if (await page('document.readyState') === 'complete' && tab.findStatus) break
      await sleep(200)
    }
    await sleep(300)
    out.afterReload = {
      visible: tab.findVisible,
      query: tab.findQuery,
      status: tab.findStatus,
      highlights: await page("CSS.highlights.get('tabby-web-profiles-find') ? CSS.highlights.get('tabby-web-profiles-find').size : 0"),
    }

    tab.destroy()
    await sleep(400)
    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
      await d.profiles.deleteProfile(p)
    }
    await d.config.save()
    return JSON.stringify(out)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
