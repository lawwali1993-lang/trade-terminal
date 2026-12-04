// Messages tab (MT5 mailbox): trade notifications of the training account
import { h, confirmBox } from '../dom.js';
import { ic } from '../icons.js';
import { tstr } from '../../term/fmt.js';
import { MT_SVG } from './mticons.js';

export class MessagesView {
  constructor(app) {
    this.app = app;
    this.open = new Set();
    this.el = h('section', { class: 'tv hidden', id: 'tv-m' });
    this.el.append(h('header', { class: 'thead mthead' }, h('button', { class: 'ib', html: MT_SVG.menu, onclick: () => app.openDrawer() }), h('h1', {}, 'الرسائل'),
      h('button', { class: 'ib', title: 'حذف الكل', html: ic('trash'), onclick: async () => { if (await confirmBox('حذف كل الرسائل؟', 'حذف', true)) { app.messages.length = 0; app.saveSoon(); this.render(); } } })));
    this.body = h('div', { class: 'tbody' });
    this.el.append(this.body);
  }
  show() { this.render(); this.app.unread = 0; this.app.updateTabBadges(); }
  frame() { if (this.app.messages.length !== this._n) this.render(); }
  render() {
    const M = this.app.messages;
    this._n = M.length;
    this.body.innerHTML = '';
    if (!M.length) { this.body.append(h('div', { class: 'empty-l' }, 'لا توجد رسائل')); return; }
    for (let k = M.length - 1; k >= 0; k--) {
      const m = M[k];
      const key = m.id;
      const el = h('div', { class: 'msg' + (this.open.has(key) ? ' open' : '') },
        h('span', { class: 'mi ' + (m.kind || ''), html: ic(m.kind === 'alert' ? 'alert' : m.kind === 'ok' ? 'check' : 'chat') }),
        h('div', { class: 't' }, h('div', { class: 'r1' }, h('b', {}, m.title), h('span', { class: 'tm ltr' }, tstr(m.t, false))), h('div', { class: 'bd' }, m.body)));
      el.onclick = () => { if (this.open.has(key)) this.open.delete(key); else this.open.add(key); el.classList.toggle('open'); };
      this.body.append(el);
    }
  }
}
