// All sound is synthesised in the browser: no audio files, nothing copyrighted.
export class Sfx {
  // volume 0..1 (from ?volume=); 0 turns sound off completely
  constructor(volume = 1) { this.ctx = null; this.out = null; this.buzz = null; this.volume = volume; }
  ensure() {
    if (!(this.volume > 0)) return false;
    try {
      if (!this.ctx) {
        this.ctx = new (window.AudioContext || window.webkitAudioContext)();
        this.out = this.ctx.createDynamicsCompressor();
        const gain = this.ctx.createGain();
        gain.gain.value = 0.5 * this.volume;
        this.out.connect(gain).connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch { this.ctx = null; }
    return this.ctx && this.ctx.state === 'running';
  }
  tone(freq, dur, { type = 'sine', vol = 0.3, to = null, delay = 0 } = {}) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  noiseBuffer(dur) {
    const n = Math.floor(this.ctx.sampleRate * dur);
    const buffer = this.ctx.createBuffer(1, n, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }
  noise(dur, { vol = 0.4, from = 900, to = 80, delay = 0 } = {}) {
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(dur);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(this.out);
    src.start(t);
  }
  // the print head: a soft mechanical whirr that runs while a poster is printing
  printStart() {
    if (!this.ensure() || this.buzz) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer(1);
    src.loop = true;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = 1500;
    f.Q.value = 2.5;
    const lfo = this.ctx.createOscillator();
    const depth = this.ctx.createGain();
    lfo.frequency.value = 11;
    depth.gain.value = 700;
    lfo.connect(depth).connect(f.frequency);
    const g = this.ctx.createGain();
    g.gain.value = 0.0001;
    g.gain.exponentialRampToValueAtTime(0.11, this.ctx.currentTime + 0.15);
    const hum = this.ctx.createOscillator();
    const hg = this.ctx.createGain();
    hum.type = 'sawtooth';
    hum.frequency.value = 92;
    hg.gain.value = 0.035;
    hum.connect(hg).connect(g);
    src.connect(f).connect(g).connect(this.out);
    src.start(); lfo.start(); hum.start();
    this.buzz = { src, lfo, hum, g };
  }
  printStop() {
    const b = this.buzz;
    if (!b) return;
    this.buzz = null;
    const t = this.ctx.currentTime;
    b.g.gain.cancelScheduledValues(t);
    b.g.gain.setValueAtTime(Math.max(0.0001, b.g.gain.value), t);
    b.g.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    for (const node of [b.src, b.lfo, b.hum]) node.stop(t + 0.25);
  }
  feed() { this.noise(0.3, { vol: 0.18, from: 2500, to: 600 }); }
  stamp() { this.noise(0.35, { vol: 0.8, from: 900, to: 60 }); this.tone(120, 0.3, { vol: 0.6, to: 45 }); }
  tick() { this.tone(1500, 0.03, { type: 'square', vol: 0.05 }); }
  nail() { this.tone(900, 0.06, { type: 'triangle', vol: 0.3, to: 300 }); this.noise(0.08, { vol: 0.3, from: 3000, to: 800 }); }
  plus() { this.tone(880, 0.1, { type: 'triangle', vol: 0.1, to: 1320 }); }
  cash(big) {
    const notes = big ? [988, 1319, 1568, 1976, 2637] : [1319, 1976];
    notes.forEach((f, i) => this.tone(f, 0.35, { type: 'triangle', vol: 0.2, delay: i * 0.07 }));
    this.noise(0.25, { vol: 0.12, from: 8000, to: 3000 });
  }
}
