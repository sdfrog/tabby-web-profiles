(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef, NgZone } = window.nodeRequire('@angular/core')
    const appRef = d.injector.get(ApplicationRef)
    const zone = d.injector.get(NgZone)
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const name = 'Find multi check'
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

    const wc = tab.view.webContents
    const page = async code => wc.executeJavaScript(code)
    zone.run(() => tab.openFind())
    await sleep(300)
    const input = tab.elementRef.nativeElement.querySelector('.find-input')
    zone.run(() => {
      input.value = 'alpha'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    for (let i = 0; i < 40 && !tab.findStatus; i++) { appRef.tick(); await sleep(100) }
    out.first = {
      status: tab.findStatus,
      allHighlights: await page("CSS.highlights.get('tabby-web-profiles-find').size"),
      activeHighlights: await page("CSS.highlights.get('tabby-web-profiles-find-active').size"),
      selection: await page('String(window.getSelection())'),
    }

    zone.run(() => tab.runFind(true))
    await sleep(500)
    out.next1 = { status: tab.findStatus }
    zone.run(() => tab.runFind(true))
    await sleep(500)
    out.next2 = { status: tab.findStatus }
    zone.run(() => tab.runFind(false))
    await sleep(500)
    out.prev1 = { status: tab.findStatus }
    zone.run(() => tab.runFind(false))
    await sleep(500)
    out.prevWrap = { status: tab.findStatus }

    // Enter through the real input handler advances too.
    zone.run(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    await sleep(500)
    out.enter = { status: tab.findStatus }

    // Case-insensitive matching.
    zone.run(() => {
      input.value = 'ALPHA'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await sleep(700)
    out.caseInsensitive = { status: tab.findStatus }

    zone.run(() => tab.closeFind())
    await sleep(500)
    out.closed = {
      visible: tab.findVisible,
      allHighlights: await page("CSS.highlights.get('tabby-web-profiles-find') ? CSS.highlights.get('tabby-web-profiles-find').size : 0"),
      selection: await page('String(window.getSelection())'),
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
