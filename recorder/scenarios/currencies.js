/**
 * The currencies a store can price in, each with how many decimals its smallest unit counts.
 */
export default {
  name: 'currencies',
  about: 'The currencies a store can price in, and the scale of each',
  needs: ['member'],
  async run(t) {
    await t.call('the currencies', 'GET', '/currencies')
  },
}
