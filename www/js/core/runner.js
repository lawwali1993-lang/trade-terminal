// Worker pool for backtests, visual testing and optimization.
const WORKER_URL = new URL('../workers/tester-worker.js', import.meta.url);

class W {
  constructor() {
    this.w = new Worker(WORKER_URL, { type: 'module' });
    this.keys = new Set();
    this.handlers = new Map();
    this.seq = 0;
    this.w.onmessage = (ev) => {
      const m = ev.data;
      const h = this.handlers.get(m.id);
      if (h) h(m);
      else if (m.type === 'dataok' && this.onData) this.onData(m);
    };
    this.w.onerror = (e) => { for (const h of this.handlers.values()) h({ type: 'error', error: { msg: e.message || 'worker error' } }); };
  }
  async data(key, bars, serverOffset) {
    if (this.keys.has(key)) return;
    await new Promise((res) => {
      this.onData = (m) => { if (m.key === key) { this.onData = null; res(); } };
      const copy = {};
      for (const k of ['t', 'o', 'h', 'l', 'c', 'v', 'sp', 'tv']) if (bars[k]) copy[k] = bars[k].slice();
      copy.volScale = bars.volScale; copy.length = bars.length;
      this.w.postMessage({ type: 'data', key, bars: copy, serverOffset }, Object.values(copy).filter((x) => x && x.buffer).map((x) => x.buffer));
    });
    this.keys.add(key);
  }
  call(msg, onMsg) {
    const id = ++this.seq;
    this.handlers.set(id, onMsg);
    this.w.postMessage({ ...msg, id });
    return id;
  }
  done(id) { this.handlers.delete(id); }
  kill() { this.w.terminate(); this.handlers.clear(); }
}

export class Runner {
  constructor() { this.pool = []; this.main = null; this.vis = null; }
  getMain() { if (!this.main) this.main = new W(); return this.main; }

  /** single backtest. returns Promise<result> */
  async run(cfg, dataset, onProgress) {
    const w = this.getMain();
    await w.data(dataset.key, dataset.bars, dataset.serverOffset);
    return new Promise((res, rej) => {
      this.cancelRun = () => { w.kill(); this.main = null; rej(new Error('cancelled')); };
      const id = w.call({ type: 'run', cfg, dataKey: dataset.key }, (m) => {
        if (m.type === 'progress') onProgress && onProgress(m);
        else if (m.type === 'done') { w.done(id); this.cancelRun = null; res(m.result); }
        else if (m.type === 'error') { w.done(id); this.cancelRun = null; rej(new Error(m.error.msg)); }
      });
    });
  }
  cancel() { if (this.cancelRun) this.cancelRun(); }

  // ---------------------------------------------------------------- visual mode
  async visualStart(cfg, dataset) {
    const w = this.getMain();
    await w.data(dataset.key, dataset.bars, dataset.serverOffset);
    return new Promise((res, rej) => {
      const id = w.call({ type: 'vstart', cfg, dataKey: dataset.key }, (m) => { w.done(id); if (m.type === 'error') rej(new Error(m.error.msg)); else res(m); });
    });
  }
  visualStep(bars, wantHandles = false) {
    const w = this.getMain();
    return new Promise((res, rej) => {
      const id = w.call({ type: 'vstep', bars, wantHandles }, (m) => { w.done(id); if (m.type === 'error') rej(new Error(m.error.msg)); else res(m); });
    });
  }
  visualStop() {
    const w = this.getMain();
    return new Promise((res) => {
      const id = w.call({ type: 'vstop' }, (m) => { w.done(id); res(m); });
    });
  }

  // ---------------------------------------------------------------- optimization
  /**
   * passes: array of input objects. onPass(result, inputs, index). returns when all done or stopped.
   */
  async optimize(cfg, dataset, passes, onPass, concurrency) {
    const n = Math.max(1, Math.min(concurrency || 2, passes.length));
    while (this.pool.length < n) this.pool.push(new W());
    await Promise.all(this.pool.slice(0, n).map((w) => w.data(dataset.key, dataset.bars, dataset.serverOffset)));
    let next = 0, stopped = false;
    this.stopOpt = () => { stopped = true; for (const w of this.pool) w.kill(); this.pool = []; };
    const worker = (w) => new Promise((resolve) => {
      const go = () => {
        if (stopped || next >= passes.length) { resolve(); return; }
        const idx = next++;
        const inputs = passes[idx];
        const id = w.call({ type: 'run', cfg: { ...cfg, inputs, light: true }, dataKey: dataset.key }, (m) => {
          if (m.type === 'done' || m.type === 'error') {
            w.done(id);
            onPass(m.type === 'done' ? m.result : { error: m.error }, inputs, idx);
            go();
          }
        });
      };
      go();
    });
    await Promise.all(this.pool.slice(0, n).map(worker));
    this.stopOpt = null;
    return !stopped;
  }
  stopOptimization() { if (this.stopOpt) this.stopOpt(); }
}
