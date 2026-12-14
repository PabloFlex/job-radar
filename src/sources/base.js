// Source d'offres interrogée à intervalle régulier
const { EventEmitter } = require('events');

class Source extends EventEmitter {
  constructor(cfg, name) {
    super();
    this.cfg = cfg;
    this.name = name;
    this.state = { ok: null, error: null, lastRun: null, lastCount: 0 };
    this.timer = null;
  }
  enabled() { return false; }
  intervalMs() { return 5 * 60000; }
  async fetchOffers() { return []; }

  async run() {
    if (!this.enabled() || this.running) return;
    this.running = true;
    try {
      const offers = await this.fetchOffers();
      this.state = { ok: true, error: null, lastRun: Date.now(), lastCount: offers.length };
      if (offers.length) this.emit('offers', offers);
    } catch (e) {
      this.state = { ...this.state, ok: false, error: e.message, lastRun: Date.now() };
      console.error(`[${this.name}]`, e.message);
    } finally {
      this.running = false;
      this.emit('state');
    }
  }

  restart() {
    this.stop();
    if (!this.enabled()) return;
    setTimeout(() => this.run(), 3000);
    this.timer = setInterval(() => this.run(), this.intervalMs());
  }
  stop() { clearInterval(this.timer); this.timer = null; }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
module.exports = { Source, sleep };
