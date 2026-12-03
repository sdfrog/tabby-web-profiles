(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const cmds = await d.commandProvider.provide({})
    const profiles = await d.profiles.getProfiles()
    const webProfiles = profiles.filter(p => p.type === 'web').map(p => ({
      name: p.name,
      id: p.id,
      template: !!p.isTemplate,
      url: p.options && p.options.url,
      description: d.profiles.getDescription(p),
      suggested: d.provider.getSuggestedName(p),
    }))
    const { WebTabComponent } = window.nodeRequire('tabby-web-profiles/lib/webTab')
    const tab = d.app.openNewTab({
      type: WebTabComponent,
      inputs: { url: 'http://127.0.0.1:8123/login?ctx=1', showAddressBar: false },
    })
    await new Promise(r => setTimeout(r, 1500))
    const wrapper = (d.app.tabs || []).find(t =>
      typeof t.getAllTabs === 'function' && t.getAllTabs().includes(tab))
    if (wrapper) {
      d.app.selectTab(wrapper)
    }
    await new Promise(r => setTimeout(r, 1200))
    let items = []
    try {
      items = await d.contextMenu.getItems(tab)
    } catch (e) {
      items = [{ label: 'ERR ' + e }]
    }
    try {
      tab.destroy()
    } catch { /* already closed */ }
    return JSON.stringify({
      cmds: cmds.map(c => ({ id: c.id, label: c.label, locations: c.locations, weight: c.weight })),
      webProfiles,
      items: items.map(i => ({ label: i.label, type: i.type || 'normal' })),
    })
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
