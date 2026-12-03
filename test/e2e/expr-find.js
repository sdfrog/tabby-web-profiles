(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef, NgZone } = window.nodeRequire('@angular/core')
    const appRef = d.injector.get(ApplicationRef)
    const zone = d.injector.get(NgZone)
    const sleep = ms => new Promise(r => setTimeout(r, ms))
    const name = 'Find feature check'
    const out = {}

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
      await d.profiles.deleteProfile(p)
    }
    await d.profiles.newProfile({
      type: 'web', name, icon: 'fas fa-globe',
      options: { url: 'http://127.0.0.1:8123/login', showAddressBar: true, autofill: false },
    })
    await d.config.save()
    const profile = (await d.profiles.getProfiles()).find(p => p.name === name)

    const tab = d.app.openNewTab(await d.provider.getNewTabParameters(profile))
    await sleep(600)
    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    }
    for (let i = 0; i < 100 && !tab.view; i++) {
      appRef.tick()
      await sleep(250)
    }
    for (let i = 0; i < 100; i++) {
      appRef.tick()
      if (await tab.view.webContents.executeJavaScript('document.readyState') === 'complete') break
      await sleep(200)
    }
    await sleep(400)

    const wc = tab.view.webContents
    out.boundsBefore = tab.view.getBounds()
    out.templateHasFindBar = !!tab.elementRef.nativeElement.querySelector('.find-bar')

    // Ctrl+F while the page itself is focused.
    wc.focus()
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'F', modifiers: ['control'] })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'F', modifiers: ['control'] })
    await sleep(500)
    appRef.tick()
    out.afterCtrlF = {
      visible: tab.findVisible,
      active: document.activeElement && (document.activeElement.className || document.activeElement.tagName),
    }
    out.boundsWithBar = tab.view.getBounds()

    // Type a query through the real input event path.
    const input = tab.elementRef.nativeElement.querySelector('.find-input')
    zone.run(() => {
      input.value = 'Password'
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    for (let i = 0; i < 40 && !tab.findStatus; i++) {
      appRef.tick()
      await sleep(100)
    }
    out.afterQuery = {
      query: tab.findQuery,
      status: tab.findStatus,
      searched: tab.findSearchedQuery,
      requestId: tab.findRequestId,
    }

    // Enter finds the next match; Shift+Enter goes back.
    zone.run(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    })
    await sleep(300)
    out.afterEnter = { status: tab.findStatus, visible: tab.findVisible }
    zone.run(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true }))
    })
    await sleep(300)
    out.afterShiftEnter = { status: tab.findStatus, visible: tab.findVisible }

    // Escape closes and clears the highlight.
    zone.run(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await sleep(400)
    appRef.tick()
    out.afterEscape = {
      visible: tab.findVisible,
      status: tab.findStatus,
      bounds: tab.view.getBounds(),
    }

    // Ctrl+F from the address bar (Angular side).
    const address = tab.elementRef.nativeElement.querySelector('.address-bar')
    address.focus()
    address.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
    await sleep(500)
    appRef.tick()
    out.fromAddressBar = {
      visible: tab.findVisible,
      active: document.activeElement && (document.activeElement.className || document.activeElement.tagName),
    }

    // F3 while the page is focused runs the search again.
    tab.closeFind()
    await sleep(300)
    zone.run(() => tab.openFind())
    await sleep(300)
    zone.run(() => {
      tab.findQuery = 'Sign in'
      tab.findSearchedQuery = ''
      tab.findStatus = ''
    })
    wc.focus()
    wc.sendInputEvent({ type: 'keyDown', keyCode: 'F3' })
    wc.sendInputEvent({ type: 'keyUp', keyCode: 'F3' })
    await sleep(500)
    out.f3 = { status: tab.findStatus, visible: tab.findVisible }

    tab.destroy()
    await sleep(500)
    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === name)) {
      await d.profiles.deleteProfile(p)
    }
    await d.config.save()
    return JSON.stringify(out)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
