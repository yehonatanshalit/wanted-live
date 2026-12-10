import { WS_URL } from './base.js';

// WebSocket link to the local server; re-emits every message as an event named by its `type`.
export class Net extends EventTarget {
  constructor() {
    super();
    this.ws = null;
    this.online = false;
  }

  connect() {
    const url = WS_URL;
    let ws;
    try {
      ws = new WebSocket(url);
    } catch {
      setTimeout(() => this.connect(), 3000);
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.online = true;
      this.dispatchEvent(new Event('online'));
    };
    ws.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (m && typeof m.type === 'string') this.dispatchEvent(new CustomEvent(m.type, { detail: m }));
    };
    ws.onclose = () => {
      const was = this.online;
      this.online = false;
      if (was) this.dispatchEvent(new Event('offline'));
      setTimeout(() => this.connect(), 2000);
    };
    ws.onerror = () => {};
  }

  send(obj) {
    if (this.online && this.ws?.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  on(type, fn) {
    this.addEventListener(type, (e) => fn(e.detail));
  }
}
