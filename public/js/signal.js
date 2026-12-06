// Tiny auto-reconnecting WebSocket client for signaling.
export class Signal extends EventTarget {
  constructor(hello) {
    super();
    this.hello = hello;
    this.retry = 0;
    this.connect();
  }
  connect() {
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 0;
      ws.send(JSON.stringify(this.hello()));
      this.dispatchEvent(new Event('open'));
    };
    ws.onmessage = (e) => {
      let msg;
      try { msg = JSON.parse(e.data); } catch { return; }
      this.dispatchEvent(new CustomEvent('message', { detail: msg }));
    };
    ws.onclose = (e) => {
      this.dispatchEvent(new Event('close'));
      if (e.code === 4000 || e.code === 4001) return; // replaced by another window
      const wait = Math.min(5000, 500 * 2 ** this.retry++);
      setTimeout(() => this.connect(), wait);
    };
  }
  send(msg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }
}
