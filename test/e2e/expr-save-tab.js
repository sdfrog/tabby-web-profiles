(async () => {
  try {
    const d = window.__tabbyWebProfiles
    const { ApplicationRef } = window.nodeRequire('@angular/core')
    const appRef = d.injector.get(ApplicationRef)
    d.ngbModal.dismissAll()
    await new Promise(r => setTimeout(r, 400))

    const url = 'http://127.0.0.1:8123/login?case=savetest'
    const fakeTab = { url }

    const calls = []
    const record = kind => (...args) => calls.push([kind, ...args])
    const originals = {
      notice: d.commandProvider.notifications.notice,
      error: d.commandProvider.notifications.error,
    }
    d.commandProvider.notifications.notice = record('notice')
    d.commandProvider.notifications.error = record('error')

    const promise = d.commandProvider.saveTabAsProfile(fakeTab)

    let input = null
    for (let i = 0; i < 30 && !input; i++) {
      await new Promise(r => setTimeout(r, 100))
      appRef.tick()
      input = document.querySelector('.modal-content input.form-control')
    }
    if (!input) {
      d.commandProvider.notifications.notice = originals.notice
      d.commandProvider.notifications.error = originals.error
      return 'ERR prompt input not found; bodyText=' + document.body.innerText.slice(0, 300)
    }

    const suggested = input.value
    input.value = 'Saved via command'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    appRef.tick()

    const button = document.querySelector('.modal-content button.btn-primary')
    if (!button) {
      return 'ERR OK button not found'
    }
    button.click()
    appRef.tick()

    const created = await promise
    await new Promise(r => setTimeout(r, 300))

    const profiles = await d.profiles.getProfiles()
    const saved = profiles.find(p => p.name === 'Saved via command')
    const result = {
      suggested,
      notifications: calls.slice(),
      created: saved ? { name: saved.name, type: saved.type, url: saved.options && saved.options.url, icon: saved.icon } : null,
      returnedProfile: created ? created.name : null,
    }

    // Duplicate detection
    await d.commandProvider.saveTabAsProfile(fakeTab)
    result.duplicateNotifications = calls.slice(result.notifications.length)

    if (saved) {
      await d.profiles.deleteProfile(saved)
      await d.config.save()
      result.cleanedUp = true
    }

    d.commandProvider.notifications.notice = originals.notice
    d.commandProvider.notifications.error = originals.error

    return JSON.stringify(result)
  } catch (e) {
    return 'ERR ' + e + '\n' + (e && e.stack)
  }
})()
