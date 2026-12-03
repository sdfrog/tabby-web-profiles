(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const { PromptModalComponent } = window.nodeRequire('tabby-core')
    const appRef = d.injector.get(ApplicationRef)
    const url = 'http://127.0.0.1:8123/login?case=chromeless'

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Chromeless test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.profiles.newProfile({
      type: 'web',
      name: 'Chromeless test',
      icon: 'fas fa-globe',
      options: {
        url,
        username: 'bare@example.com',
        password: 'bare-pass',
        autofill: true,
        showAddressBar: false,
      },
    })
    await d.config.save()

    const profile = (await d.profiles.getProfiles()).find(p => p.name === 'Chromeless test')
    const params = await d.provider.getNewTabParameters(profile)
    const tab = d.app.openNewTab(params)

    const result = {
      paramsShowAddressBar: params.inputs.showAddressBar,
      recovery: null,
      viewCreated: false,
      toolbarPresent: null,
      boundsVisible: null,
      overlayParked: null,
      overlayRestored: null,
      autofill: null,
      tabClosed: null,
      commands: null,
      buttonTitles: null,
      findBrowserTab: null,
    }

    await new Promise(r => setTimeout(r, 600))
    appRef.tick()
    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    }

    for (let i = 0; i < 80 && !tab.view; i++) {
      await new Promise(r => setTimeout(r, 250))
      appRef.tick()
    }
    result.viewCreated = !!tab.view
    const host = tab.elementRef.nativeElement
    result.toolbarPresent = !!host.querySelector('.toolbar')

    result.recovery = await tab.getRecoveryToken()

    const bounds1 = tab.view && tab.view.getBounds()
    result.boundsVisible = bounds1 ? { x: bounds1.x, width: bounds1.width, height: bounds1.height } : null

    const modal = d.ngbModal.open(PromptModalComponent)
    modal.componentInstance.prompt = 'park test'
    await new Promise(r => setTimeout(r, 700))
    const bounds2 = tab.view && tab.view.getBounds()
    result.overlayParked = bounds2 ? { x: bounds2.x, width: bounds2.width } : null
    modal.dismiss()
    await new Promise(r => setTimeout(r, 700))
    const bounds3 = tab.view && tab.view.getBounds()
    result.overlayRestored = bounds3 ? { x: bounds3.x, width: bounds3.width } : null

    const raw = await tab.view.webContents.executeJavaScript(
      "JSON.stringify({u:(document.querySelector('input[name=username]')||{}).value||'',p:(document.querySelector('input[name=password]')||{}).value||''})")
    const parsed = JSON.parse(raw)
    result.autofill = !!(parsed.u && parsed.p)

    result.commands = (await d.commandProvider.provide({})).map(c => ({
      id: c.id,
      label: c.label,
      hasLocations: !!c.locations,
    }))
    result.buttonTitles = Array.from(document.querySelectorAll('button'))
      .map(b => b.title || '')
      .filter(t => /web page|browser|web app/i.test(t))
    result.findBrowserTab = !!d.contextMenu && typeof d.contextMenu.getItems === 'function'

    tab.destroy()
    await new Promise(r => setTimeout(r, 500))
    result.tabClosed = { viewGone: !tab.view, tabs: (d.app.tabs || []).length }

    for (const p of (await d.profiles.getProfiles()).filter(x => x.name === 'Chromeless test')) {
      await d.profiles.deleteProfile(p)
    }
    await d.config.save()

    return JSON.stringify(result)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
