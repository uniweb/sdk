/**
 * The ledger: for each item, the token a write of it is guarded by, and how the viewer last read
 * it. No React.
 *
 * The engine guards an item's `update`, `delete` and `move` by the item's token, its
 * `updated_at`, and refuses one sent with an older token as a `conflict`. A token comes from three
 * places, and the ledger keeps the latest: a read, which shows the version the viewer was given; a
 * write, which answers the item's next token; and a conflict, which names its current one. So the
 * first write after a read is guarded by what the viewer was shown, and a write after a conflict
 * by what the engine holds now.
 *
 * A read never takes a token back. One sent before the client wrote an item, and answered after,
 * carries the item's older token, so a read is marked when it starts, and its tokens are taken
 * only for items not written since.
 *
 * It also keeps whether the viewer read an item's current version in every language or only in
 * the page's, and in which section, which is what refuses a write that would put one language's
 * value in every language (`writeItems`).
 */
import { GUARDED, ITEM, KIND, OP } from './engine.js'

class Ledger {
  constructor() {
    this.tokens = new Map()
    this.written = new Map()
    this.inOne = new Set()
    this.inAll = new Map()
    this.sections = new Map()
    this.clock = 0
  }

  /** A point in the ledger's history: taken when a read starts. */
  mark() {
    this.clock += 1
    return this.clock
  }

  /**
   * Take the tokens a read carried, for each item the client hasn't written since the read began.
   *
   * @param {object[]} items - a read's items, as the engine sends them
   * @param {number} mark - taken before the read was sent
   * @param {boolean} inOneLanguage - whether the read answered in the page's language
   */
  observe(items, mark, inOneLanguage) {
    if (!Array.isArray(items)) return
    for (const item of items) {
      const id = item?.[ITEM.id]
      const token = item?.[ITEM.token]
      if (id == null || token == null) continue
      const key = String(id)
      if ((this.written.get(key) ?? 0) > mark) continue
      this.tokens.set(key, token)
      if (!inOneLanguage) {
        this.inAll.set(key, token)
        this.inOne.delete(key)
      } else if (this.inAll.get(key) !== token) {
        this.inOne.add(key)
      }
      if (item[ITEM.section] != null) this.sections.set(key, item[ITEM.section])
    }
  }

  /** Whether the viewer read the item's current version only in the page's language. */
  readInOneLanguage(id) {
    return this.inOne.has(String(id))
  }

  /** The section the item was last read in. */
  sectionOf(id) {
    return this.sections.get(String(id)) ?? null
  }

  /** An op for the engine, with its guard when the ledger holds the item's token. */
  guard(op) {
    if (!GUARDED.has(op[OP.kind]) || op[OP.item] == null || op[OP.guard] != null) return op
    const token = this.tokens.get(String(op[OP.item]))
    return token == null ? op : { ...op, [OP.guard]: token }
  }

  /**
   * Take a write's answer: each result against the op in its place, since a delete's result names
   * no item.
   *
   * @param {object} answer - the engine's answer to the write
   * @param {object[]} ops - the ops as sent, in order
   */
  absorb(answer, ops) {
    const results = Array.isArray(answer?.[OP.results]) ? answer[OP.results] : [answer]
    results.forEach((result, i) => {
      const op = ops[i]
      const id = result?.[OP.item] ?? op?.[OP.item]
      if (id == null) return
      if (op?.[OP.kind] === KIND.delete) return this.forget(id)
      const token = result?.[OP.resultToken]
      if (token == null) return
      this.tokens.set(String(id), token)
      this.written.set(String(id), this.mark())
    })
  }

  /** On a conflict, take the item's current token, so the next write is guarded by it. */
  rebase(id, token) {
    if (id == null || token == null) return
    this.tokens.set(String(id), token)
    this.written.set(String(id), this.mark())
  }

  forget(id) {
    const key = String(id)
    this.tokens.delete(key)
    this.inOne.delete(key)
    this.inAll.delete(key)
    this.sections.delete(key)
  }
}

/** The client's ledger, made when a read or a write first needs it. */
export function ledgerOf(client) {
  client.ledger ??= new Ledger()
  return client.ledger
}
