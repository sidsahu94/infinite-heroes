/**
 * INFINITE HEROES: Procedural audio engine
 * -----------------------------------------
 * All audio is synthesised at runtime with the Web Audio API (oscillators,
 * noise buffers, filters, envelopes). This means the game ships with zero
 * third-party audio assets: no licensing risk: while still delivering:
 *   - layered combat SFX (impacts, beams, lightning, shield, ultimate)
 *   - per-hero ability signatures
 *   - UI feedback
 *   - an adaptive ambient music bed that intensifies with combat
 *
 * Everything is generated, nothing is sampled from other games.
 */

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicGain = null;
    this.sfxGain = null;
    this.ambienceGain = null;
    this.ambienceSrc = null;
    this.volume = 0.7;
    this.sfxLevel = 0.85;
    this.musicLevel = 0.32;
    this.ambienceLevel = 0.25;
    this.enabled = false;
    this.musicNodes = [];
    this.combatIntensity = 0;
  }

  init() {
    if (this.enabled) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    this.sfxGain = this.ctx.createGain(); this.sfxGain.gain.value = this.sfxLevel; this.sfxGain.connect(this.master);
    this.musicGain = this.ctx.createGain(); this.musicGain.gain.value = this.musicLevel; this.musicGain.connect(this.master);
    this.ambienceGain = this.ctx.createGain(); this.ambienceGain.gain.value = this.ambienceLevel; this.ambienceGain.connect(this.master);
    this.enabled = true;
    this.startMusic();
  }

  setVolume(v) {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  setChannelVolumes({ music, sfx, ambience } = {}) {
    if (typeof music === 'number') {
      this.musicLevel = music;
      if (this.musicGain) this.musicGain.gain.value = music;
    }
    if (typeof sfx === 'number') {
      this.sfxLevel = sfx;
      if (this.sfxGain) this.sfxGain.gain.value = sfx;
    }
    if (typeof ambience === 'number') {
      this.ambienceLevel = ambience;
      if (this.ambienceGain) this.ambienceGain.gain.value = ambience;
    }
  }

  resume() { if (this.ctx?.state === 'suspended') this.ctx.resume(); }

  /* ------------------------------ primitives ------------------------------ */

  routeDest(dest, pan = 0) {
    const out = dest || this.sfxGain;
    if (!pan || !this.ctx?.createStereoPanner) return out;
    const p = this.ctx.createStereoPanner();
    p.pan.value = Math.max(-0.95, Math.min(0.95, pan));
    p.connect(out);
    return p;
  }

  tone({ freq = 440, dur = 0.15, type = 'sine', gain = 0.3, sweepTo = null, attack = 0.005, dest = null, detune = 0, pan = 0 }) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (sweepTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + dur);
    if (detune) osc.detune.value = detune;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    osc.connect(g); g.connect(this.routeDest(dest, pan));
    osc.start(t); osc.stop(t + dur + 0.02);
  }

  noise({ dur = 0.15, gain = 0.3, filter = 'lowpass', freq = 1200, sweepTo = null, q = 1, pan = 0 }) {
    if (!this.enabled) return;
    const t = this.ctx.currentTime;
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const f = this.ctx.createBiquadFilter(); f.type = filter; f.frequency.value = freq; f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(40, sweepTo), t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.routeDest(this.sfxGain, pan));
    src.start(t); src.stop(t + dur + 0.02);
  }

  /** Surface-dependent footsteps triggered strictly on real locomotion strides. */
  footstep(surface = 'asphalt', sprinting = false) {
    if (!this.enabled) return;
    const gain = sprinting ? 0.11 : 0.065;
    const jitter = 0.92 + Math.random() * 0.16;
    if (surface === 'metal') {
      this.tone({ freq: 520 * jitter, dur: 0.065, type: 'triangle', gain: gain * 0.85, sweepTo: 240 });
      this.noise({ dur: 0.045, gain, filter: 'bandpass', freq: 2600 * jitter, q: 2.2 });
    } else if (surface === 'ice') {
      this.noise({ dur: 0.075, gain, filter: 'highpass', freq: 3400 * jitter, sweepTo: 1800 });
    } else if (surface === 'water') {
      this.noise({ dur: 0.11, gain: gain * 1.2, filter: 'bandpass', freq: 1400 * jitter, sweepTo: 620, q: 1.4 });
    } else if (surface === 'stone') {
      this.tone({ freq: 145 * jitter, dur: 0.05, type: 'sine', gain: gain * 0.9, sweepTo: 70 });
      this.noise({ dur: 0.045, gain, filter: 'lowpass', freq: 1100 * jitter });
    } else {
      // Rain-slicked asphalt default
      this.tone({ freq: 120 * jitter, dur: 0.055, type: 'sine', gain: gain * 0.75, sweepTo: 65 });
      this.noise({ dur: 0.055, gain: gain * 0.9, filter: 'bandpass', freq: 1500 * jitter, q: 1.1 });
    }
  }

  setAmbience(kind = null) {
    if (this.ambienceSrc) {
      try { this.ambienceSrc.stop(); } catch {}
      this.ambienceSrc = null;
    }
    if (!this.enabled || !this.ambienceGain || !kind) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const filt = this.ctx.createBiquadFilter();
    filt.type = kind === 'rain' ? 'bandpass' : 'lowpass';
    filt.frequency.value = kind === 'rain' ? 1850 : 420;
    filt.Q.value = kind === 'rain' ? 0.65 : 0.9;
    const g = this.ctx.createGain();
    g.gain.value = kind === 'rain' ? 0.09 : 0.07;
    src.connect(filt); filt.connect(g); g.connect(this.ambienceGain);
    src.start();
    this.ambienceSrc = src;
  }

  /* ------------------------------ SFX library ------------------------------ */

  uiClick() { this.tone({ freq: 880, dur: 0.05, type: 'square', gain: 0.06, sweepTo: 1200 }); }
  uiHover() { this.tone({ freq: 1400, dur: 0.03, type: 'sine', gain: 0.03 }); }
  uiError() { this.tone({ freq: 220, dur: 0.2, type: 'sawtooth', gain: 0.14, sweepTo: 110 }); }

  hitLight() {
    this.noise({ dur: 0.09, gain: 0.28, filter: 'bandpass', freq: 2200, sweepTo: 800, q: 1.2 });
    this.tone({ freq: 220, dur: 0.08, type: 'triangle', gain: 0.18, sweepTo: 90 });
  }

  hitHeavy() {
    this.noise({ dur: 0.18, gain: 0.38, filter: 'lowpass', freq: 1400, sweepTo: 200 });
    this.tone({ freq: 130, dur: 0.22, type: 'sawtooth', gain: 0.22, sweepTo: 50 });
  }

  crit() {
    this.tone({ freq: 1600, dur: 0.12, type: 'square', gain: 0.14, sweepTo: 2400 });
    this.noise({ dur: 0.1, gain: 0.2, filter: 'highpass', freq: 3000 });
  }

  swing() { this.noise({ dur: 0.12, gain: 0.1, filter: 'bandpass', freq: 900, sweepTo: 2400, q: 2 }); }

  // Hero ability signatures
  repulsor() {
    this.tone({ freq: 1200, dur: 0.35, type: 'sine', gain: 0.3, sweepTo: 300 });
    this.tone({ freq: 1800, dur: 0.3, type: 'triangle', gain: 0.16, sweepTo: 500, detune: 8 });
    this.noise({ dur: 0.3, gain: 0.16, filter: 'highpass', freq: 1800, sweepTo: 400 });
  }

  shieldUp() {
    this.tone({ freq: 300, dur: 0.5, type: 'sine', gain: 0.22, sweepTo: 800 });
    this.tone({ freq: 600, dur: 0.45, type: 'triangle', gain: 0.14, sweepTo: 1400 });
    this.noise({ dur: 0.4, gain: 0.1, filter: 'lowpass', freq: 600 });
  }

  missile() {
    for (let i = 0; i < 3; i++) setTimeout(() => this.noise({ dur: 0.25, gain: 0.12, filter: 'bandpass', freq: 1600, sweepTo: 4000, q: 1.5 }), i * 55);
    this.tone({ freq: 700, dur: 0.3, type: 'sawtooth', gain: 0.1, sweepTo: 1400 });
  }

  lightning() {
    this.noise({ dur: 0.4, gain: 0.34, filter: 'highpass', freq: 800, sweepTo: 5000 });
    this.tone({ freq: 90, dur: 0.5, type: 'sawtooth', gain: 0.2, sweepTo: 40 });
    this.tone({ freq: 2200, dur: 0.2, type: 'square', gain: 0.1, sweepTo: 800 });
  }

  charge() {
    this.tone({ freq: 80, dur: 0.6, type: 'sawtooth', gain: 0.26, sweepTo: 240 });
    this.noise({ dur: 0.6, gain: 0.2, filter: 'lowpass', freq: 500, sweepTo: 1800 });
  }

  blink() {
    this.tone({ freq: 2000, dur: 0.14, type: 'sine', gain: 0.2, sweepTo: 400 });
    this.noise({ dur: 0.14, gain: 0.14, filter: 'highpass', freq: 2500 });
  }

  shockwave() {
    this.tone({ freq: 70, dur: 0.7, type: 'sine', gain: 0.34, sweepTo: 30 });
    this.noise({ dur: 0.55, gain: 0.32, filter: 'lowpass', freq: 900, sweepTo: 120 });
  }

  ult() {
    this.tone({ freq: 160, dur: 1.4, type: 'sawtooth', gain: 0.22, sweepTo: 900 });
    this.tone({ freq: 320, dur: 1.4, type: 'sine', gain: 0.16, sweepTo: 1800, detune: 10 });
    this.noise({ dur: 1.4, gain: 0.18, filter: 'bandpass', freq: 600, sweepTo: 4000, q: 0.7 });
  }

  hurt() {
    this.tone({ freq: 180, dur: 0.2, type: 'triangle', gain: 0.16, sweepTo: 80 });
    this.noise({ dur: 0.12, gain: 0.12, filter: 'lowpass', freq: 700 });
  }

  death() {
    this.tone({ freq: 220, dur: 0.9, type: 'sawtooth', gain: 0.2, sweepTo: 40 });
    this.noise({ dur: 0.7, gain: 0.2, filter: 'lowpass', freq: 500, sweepTo: 80 });
  }

  enemyDeath() {
    this.noise({ dur: 0.2, gain: 0.18, filter: 'bandpass', freq: 600, sweepTo: 200, q: 1 });
    this.tone({ freq: 140, dur: 0.25, type: 'square', gain: 0.1, sweepTo: 60 });
  }

  pickUp() {
    this.tone({ freq: 660, dur: 0.1, type: 'sine', gain: 0.14, sweepTo: 990 });
    setTimeout(() => this.tone({ freq: 990, dur: 0.12, type: 'sine', gain: 0.14 }), 70);
  }

  objectiveDone() {
    [523, 659, 784].forEach((f, i) => setTimeout(() => this.tone({ freq: f, dur: 0.25, type: 'triangle', gain: 0.14 }), i * 90));
  }

  bossPhase() {
    this.tone({ freq: 55, dur: 1.2, type: 'sawtooth', gain: 0.3, sweepTo: 110 });
    this.noise({ dur: 1.0, gain: 0.16, filter: 'lowpass', freq: 300, sweepTo: 900 });
  }

  victory() {
    [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => this.tone({ freq: f, dur: 0.5, type: 'triangle', gain: 0.16, attack: 0.02 }), i * 140));
  }

  defeat() {
    [392, 330, 262].forEach((f, i) => setTimeout(() => this.tone({ freq: f, dur: 0.6, type: 'sine', gain: 0.16 }), i * 200));
  }

  /* ------------------------------ adaptive music ------------------------------ */

  startMusic() {
    if (!this.enabled || !this.musicGain) return;
    // Slow pad on a minor progression, plus a soft pulse
    const t = this.ctx.currentTime;
    const freqs = [110, 130.81, 164.81, 220]; // Am-ish drone
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass'; filt.frequency.value = 700;
      osc.type = 'sawtooth'; osc.frequency.value = f; osc.detune.value = (Math.random() - 0.5) * 12;
      g.gain.value = 0.045;
      osc.connect(filt); filt.connect(g); g.connect(this.musicGain);
      osc.start(t);
      this.musicNodes.push({ osc, gain: g, baseFreq: f });
    }
    // Subtle LFO on the filter... kept static for CPU; add a slow gain pulse
    this.musicPulse = setInterval(() => {
      if (!this.enabled) return;
      const c = this.ctx.currentTime;
      for (const n of this.musicNodes) {
        n.gain.gain.cancelScheduledValues(c);
        n.gain.gain.setValueAtTime(n.gain.gain.value, c);
        n.gain.gain.linearRampToValueAtTime(0.045 + this.combatIntensity * 0.03, c + 0.8);
      }
    }, 900);
  }

  setCombatIntensity(v) { this.combatIntensity = Math.max(0, Math.min(1, v)); }

  stopMusic() { if (this.musicPulse) clearInterval(this.musicPulse); }
}

export default AudioEngine;
