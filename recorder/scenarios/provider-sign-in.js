/**
 * Signing in through a provider, as far as an engine answers without the provider's own page: the
 * providers it offers; a sign-in started, which sends the browser to the provider; one that would
 * come back to an address the engine doesn't allow, and one through a provider it doesn't offer,
 * refused; the way back from a provider that refused, and to a browser that started no sign-in.
 * Then elevating through a provider, which a signed-in member starts the same way.
 *
 * On an engine that offers sign-in through Google and Microsoft: a developer's machine with their
 * test clients, as the playground setup brings up. The member is any account signed in there.
 */
export default {
  name: 'provider-sign-in',
  about: 'A visitor starts a sign-in through a provider, and comes back from one that refused',
  needs: ['member'],
  async run(t) {
    const origin = new URL(t.base).origin
    const back = `${origin}/sign-in`
    const visitor = { as: 'visitor' }
    const start = (label, provider, redirect, as = visitor) =>
      t.call(label, 'GET', `/auth/oauth/${provider}/authorize`, { ...as, query: { redirect_uri: redirect, state: 'uw-signin' } })

    await t.call('how visitors may sign in, through providers too', 'GET', '/auth/providers', visitor)
    const started = await start('a sign-in through Google, started', 'google', back)
    await start('a sign-in coming back to an address the engine does not allow', 'google', 'https://elsewhere.example/sign-in', { as: 'stranger' })
    await start('a sign-in through a provider the engine does not offer', 'nosuch', back, { as: 'stranger' })

    const location = started.headers.get('location')
    if (!location) return
    const provider = new URL(location)
    const callback = provider.searchParams.get('redirect_uri')
    const state = provider.searchParams.get('state')
    if (!callback || !state) return
    t.note(`A sign-in through Google goes to ${provider.origin}${provider.pathname}, and comes back to the engine's ${new URL(callback).pathname}`)
    const wayBack = (params) => {
      const url = new URL(callback)
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
      return url.href
    }
    await t.call('the way back from a provider that refused', 'GET', null, { ...visitor, url: wayBack({ state, error: 'access_denied' }) })
    await t.call('the way back to a browser that started no sign-in', 'GET', null, { as: 'stranger', url: wayBack({ state: 'started-elsewhere', code: 'a-code' }) })

    await t.call('who the member is', 'GET', '/auth/me')
    await t.call('an elevation through Google, started', 'GET', '/auth/elevate/google/authorize', { query: { redirect_uri: `${origin}/account`, state: 'uw-elevate-1' } })
  },
}
