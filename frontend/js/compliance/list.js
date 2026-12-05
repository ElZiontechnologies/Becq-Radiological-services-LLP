// A table that grows: Show more adds the next page below the rows already there.

import { empty, table, toast } from '../core.js';

/**
 * o = { fetch(page) -> { items, total, pageSize } or throws, heads, row(item, number), wire(rows, items, reload),
 * word, none, pages, keep(pages) }. pages is how many were open before, so a redraw shows as much as before.
 */
export function growingList(host, o) {
  let items = [];
  let pages = 0;
  let total = 0;
  const turn = Symbol('list');
  host.turn = turn;
  // A newer list or reload in the same place makes older answers useless.
  let latest = 0;
  const stale = (mine) => host.turn !== turn || mine !== latest;

  const take = (result) => {
    // A record added meanwhile pushes one onto the next page; it is not listed twice.
    const have = new Set(items.map((x) => x.id));
    const fresh = result.items.filter((x) => !have.has(x.id));
    items = items.concat(fresh);
    total = result.total;
    return fresh;
  };

  const append = (batch, from) => {
    const rows = document.createElement('tbody');
    rows.innerHTML = batch.map((item, i) => o.row(item, from + i + 1)).join('');
    // Connected before they are moved in, so rows already on screen are not connected twice.
    o.wire(rows, batch, reload);
    host.querySelector('tbody').append(...rows.children);
  };

  const foot = () => {
    const box = host.querySelector('.list-foot');
    box.innerHTML = `<span>Showing ${items.length} of ${total} ${o.word}${total === 1 ? '' : 's'}</span>` +
      (items.length < total ? '<button class="btn" data-more>Show more</button>' : '');
    const button = box.querySelector('[data-more]');
    if (!button) return;
    button.addEventListener('click', async () => {
      const mine = latest;
      button.disabled = true;
      try {
        const result = await o.fetch(pages + 1);
        if (stale(mine)) return;
        pages += 1;
        o.keep(pages);
        const from = items.length;
        append(take(result), from);
        foot();
      } catch (error) {
        button.disabled = false;
        toast(error.message, 'bad');
      }
    });
  };

  /** Reads again as many pages as are open, after a change to the records. */
  async function reload() {
    const mine = ++latest;
    const wanted = Math.max(1, pages || o.pages);
    const results = [];
    try {
      do {
        results.push(await o.fetch(results.length + 1));
      } while (results.length < wanted && results.length * results[0].pageSize < results[0].total);
    } catch (error) {
      if (!stale(mine)) host.innerHTML = empty(error.message);
      return;
    }
    if (stale(mine)) return;
    items = [];
    results.forEach(take);
    pages = results.length;
    o.keep(pages);
    if (!items.length) {
      host.innerHTML = empty(o.none);
      return;
    }
    host.innerHTML = `<div class="wide-list fit-list">${table(o.heads, [])}</div><div class="list-foot"></div>`;
    append(items, 0);
    foot();
  }

  reload();
}
