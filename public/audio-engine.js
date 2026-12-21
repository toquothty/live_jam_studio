// Studio-grade Web Audio Synth & Live-Patching Sequencer Engine

const NOTE_SEMITONES = {
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
};

const CHORD_INTERVALS = {
  '': [0, 4, 7],
  maj: [0, 4, 7],
  m: [0, 3, 7],
  min: [0, 3, 7],
  dim: [0, 3, 6],
  aug: [0, 4, 8],
  sus2: [0, 2, 7],
  sus4: [0, 5, 7],
  sus: [0, 5, 7],
  '5': [0, 7, 12],
  '6': [0, 4, 7, 9],
  m6: [0, 3, 7, 9],
  min6: [0, 3, 7, 9],
  '7': [0, 4, 7, 10],
  maj7: [0, 4, 7, 11],
  M7: [0, 4, 7, 11],
  m7: [0, 3, 7, 10],
  min7: [0, 3, 7, 10],
  dim7: [0, 3, 6, 9],
  m7b5: [0, 3, 6, 10],
  '9': [0, 4, 7, 10, 14],
  maj9: [0, 4, 7, 11, 14],
  m9: [0, 3, 7, 10, 14],
  min9: [0, 3, 7, 10, 14],
  add9: [0, 4, 7, 14],
  madd9: [0, 3, 7, 14],
  '11': [0, 4, 7, 10, 14, 17],
  m11: [0, 3, 7, 10, 14, 17],
  '13': [0, 4, 7, 10, 14, 21],
  m13: [0, 3, 7, 10, 14, 21],
  '7b9': [0, 4, 7, 10, 13],
  '7#9': [0, 4, 7, 10, 15],
  '7sus4': [0, 5, 7, 10],
  '9sus4': [0, 5, 7, 10, 14],
};

export function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function parseNoteName(str) {
  if (typeof str === 'number') return str;
  if (!str || typeof str !== 'string') return null;
  const m = str.trim().match(/^([A-Ga-g])([#b]?)(-?\d)$/);
  if (!m) return null;
  const key = m[1].toUpperCase() + m[2];
  const semi = NOTE_SEMITONES[key];
  if (semi === undefined) return null;
  const oct = parseInt(m[3], 10);
  return (oct + 1) * 12 + semi;
}

export function parseChord(symbol, baseOctave = 4) {
  if (!symbol || typeof symbol !== 'string') {
    return { root: 60, bass: 48, notes: [60, 64, 67] };
  }
  const [mainPart, slashBass] = symbol.trim().split('/');
  const m = mainPart.match(/^([A-Ga-g])([#b]?)(.*)$/);
  if (!m) return { root: 60, bass: 48, notes: [60, 64, 67] };

  const rootName = m[1].toUpperCase() + m[2];
  const quality = (m[3] || '').trim();
  const rootSemi = NOTE_SEMITONES[rootName] ?? 0;

  let intervals = CHORD_INTERVALS[quality];
  if (!intervals) {
    // Fallback heuristic
    if (quality.startsWith('maj') || quality.startsWith('M')) intervals = [0, 4, 7, 11];
    else if (quality.startsWith('m')) intervals = [0, 3, 7, 10];
    else if (quality.includes('7')) intervals = [0, 4, 7, 10];
    else intervals = [0, 4, 7];
  }

  const baseMidi = (baseOctave + 1) * 12 + rootSemi;
  // Compact close voicing around C4–E5 for warmth
  const notes = intervals.map((iv) => {
    let n = baseMidi + iv;
    while (n > (baseOctave + 2) * 12 + 4) n -= 12;
    return n;
  });

  let bassSemi = rootSemi;
  if (slashBass) {
    const bm = slashBass.trim().match(/^([A-Ga-g])([#b]?)$/);
    if (bm) {
      const bn = bm[1].toUpperCase() + bm[2];
      if (NOTE_SEMITONES[bn] !== undefined) bassSemi = NOTE_SEMITONES[bn];
    }
  }

  return { rootSemi, bassSemi, notes, intervals };
}

function parseStepVelocity(ch) {
  if (typeof ch === 'number') return Math.max(0, Math.min(1, ch));
  if (!ch || ch === '.' || ch === '-' || ch === ' ') return 0;
  if (ch === 'X') return 1.0;
  if (ch === 'x') return 0.72;
  if (ch === 'o') return 0.48;
  const num = Number(ch);
  if (!Number.isNaN(num)) return Math.max(0, Math.min(1, num / 9));
  return 0.8;
}

export class LiveAudioEngine {
  constructor({ onStep, onTrigger, onPatchApplied, onSectionChange } = {}) {
    this.ctx = null;
    this.isPlaying = false;
    this.jam = null;
    this.pendingJam = null;
    this.pendingNote = '';
    this.onStep = onStep || (() => {});
    this.onTrigger = onTrigger || (() => {});
    this.onPatchApplied = onPatchApplied || (() => {});
    this.onSectionChange = onSectionChange || (() => {});

    // Section / bar progression grid state
    this.activeSectionIdx = 0;
    this.pendingSectionIdx = null;
    this.loopMode = 'loop'; // 'loop' | 'sequence'
    this.songChain = []; // empty = cycle all sections in order
    this.chainPos = 0;
    this.sectionBar = 0;

    this.mutes = {
      drums: false,
      bass: false,
      chords: false,
      lead: false,
      perc: false,
    };
    this.overrides = {
      filterCutoff: null,
      reverb: null,
      volume: null,
    };

    // Sequencer timing
    this.currentStep = 0; // 0..15 within bar
    this.barIndex = 0;
    this.nextNoteTime = 0;
    this.timerId = null;
    this.noiseBuffer = null;
    this.analyser = null;
  }

  init() {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    // Master chain:
    // Dry + SidechainBus -> MasterFilter -> Compressor -> MasterGain -> Analyser -> Destination
    // SidechainBus gets ducked slightly on kicks
    this.masterFilter = this.ctx.createBiquadFilter();
    this.masterFilter.type = 'lowpass';
    this.masterFilter.frequency.value = 14000;
    this.masterFilter.Q.value = 1.2;

    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -14;
    this.compressor.knee.value = 16;
    this.compressor.ratio.value = 4;
    this.compressor.attack.value = 0.004;
    this.compressor.release.value = 0.14;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.85;

    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.78;

    // Buses
    this.drumBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain(); // ducks on kick!

    // Stereo Procedural Plate Reverb
    this.reverbSend = this.ctx.createGain();
    this.reverbSend.gain.value = 0.28;
    this.reverbNode = this.ctx.createConvolver();
    this.reverbNode.buffer = this._createReverbIR(2.1, 2.6);

    // Tempo-synced Ping-Pong Delay
    this.delaySend = this.ctx.createGain();
    this.delaySend.gain.value = 0.22;
    this.delayL = this.ctx.createDelay(2.0);
    this.delayR = this.ctx.createDelay(2.0);
    this.delayL.delayTime.value = 0.375;
    this.delayR.delayTime.value = 0.25;
    this.delayFeedback = this.ctx.createGain();
    this.delayFeedback.gain.value = 0.36;
    this.delayFilter = this.ctx.createBiquadFilter();
    this.delayFilter.type = 'lowpass';
    this.delayFilter.frequency.value = 3400;
    this.delayPanL = this.ctx.createStereoPanner();
    this.delayPanR = this.ctx.createStereoPanner();
    this.delayPanL.pan.value = -0.65;
    this.delayPanR.pan.value = 0.65;

    this.delaySend.connect(this.delayFilter);
    this.delayFilter.connect(this.delayL);
    this.delayL.connect(this.delayPanL);
    this.delayPanL.connect(this.masterFilter);
    this.delayL.connect(this.delayR);
    this.delayR.connect(this.delayPanR);
    this.delayPanR.connect(this.masterFilter);
    this.delayR.connect(this.delayFeedback);
    this.delayFeedback.connect(this.delayFilter);

    // Wiring
    this.drumBus.connect(this.masterFilter);
    this.musicBus.connect(this.masterFilter);
    this.reverbSend.connect(this.reverbNode);
    this.reverbNode.connect(this.masterFilter);

    this.masterFilter.connect(this.compressor);
    this.compressor.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(this.ctx.destination);

    // Noise buffer for drums/percussion
    this.noiseBuffer = this._createNoiseBuffer(1.5);

    if (this.jam) {
      this._applyContinuousParams(this.jam, true);
    }
  }

  _createNoiseBuffer(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buf;
  }

  _createReverbIR(duration, decay) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * duration);
    const ir = this.ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return ir;
  }

  setJam(newJam, isInitial = false) {
    if (!this.jam || isInitial || !this.isPlaying || newJam.quantize === 'now') {
      this.jam = newJam;
      this.pendingJam = null;
      if (isInitial && typeof newJam.activeSection === 'number') {
        this.activeSectionIdx = newJam.activeSection;
      }
      if (isInitial && newJam.loopMode) {
        this.loopMode = newJam.loopMode;
      }
      this._applyContinuousParams(newJam, isInitial);
      this.onPatchApplied(newJam, isInitial);
      return { queued: false };
    }
    // Smoothly ramp continuous params right away so filter sweeps & reverb changes feel instant
    this._applyContinuousParams(newJam, false);
    this.pendingJam = newJam;
    return { queued: true, quantize: newJam.quantize || 'beat' };
  }

  selectSection(index, immediate = false) {
    const sections = this.jam?.sections;
    if (!sections || !sections.length) return;
    const clamped = Math.max(0, Math.min(sections.length - 1, index));
    if (!this.isPlaying || immediate) {
      this.activeSectionIdx = clamped;
      this.pendingSectionIdx = null;
      this.sectionBar = 0;
      this.barIndex = 0;
      const chainIdx = this.songChain.indexOf(clamped);
      if (chainIdx !== -1) this.chainPos = chainIdx;
      this.onSectionChange({ active: clamped, pending: null, sectionBar: 0 });
      return;
    }
    this.pendingSectionIdx = clamped;
    this.onSectionChange({ active: this.activeSectionIdx, pending: clamped, sectionBar: this.sectionBar });
  }

  setLoopMode(mode) {
    this.loopMode = mode === 'sequence' ? 'sequence' : 'loop';
  }

  setSongChain(chain) {
    this.songChain = Array.isArray(chain) ? [...chain] : [];
    const idx = this.songChain.indexOf(this.activeSectionIdx);
    this.chainPos = idx === -1 ? 0 : idx;
  }

  _getActiveProgression() {
    const sections = this.jam?.sections;
    if (sections && sections.length) {
      const idx = Math.max(0, Math.min(sections.length - 1, this.activeSectionIdx));
      if (sections[idx]?.progression?.length) return sections[idx].progression;
    }
    return this.jam?.progression || [{ chord: 'G', bars: 1 }];
  }

  _getTotalBars(prog) {
    let total = 0;
    for (const p of prog) total += p.bars || 1;
    return Math.max(1, total);
  }

  _applyContinuousParams(jam, immediate = false) {
    if (!this.ctx || !jam) return;
    const now = this.ctx.currentTime;
    const tc = immediate ? 0.01 : 0.08;
    const m = jam.master || {};

    const vol = this.overrides.volume ?? m.volume ?? 0.85;
    const cutoff = this.overrides.filterCutoff ?? m.filterCutoff ?? 14000;
    const q = m.filterResonance ?? 1.2;
    const rev = this.overrides.reverb ?? m.reverb ?? 0.28;
    const del = m.delay ?? 0.22;
    const bpm = jam.bpm || 120;

    this.masterGain.gain.setTargetAtTime(vol, now, tc);
    this.masterFilter.frequency.setTargetAtTime(Math.max(120, Math.min(18000, cutoff)), now, tc);
    this.masterFilter.Q.setTargetAtTime(Math.max(0.5, Math.min(12, q)), now, tc);
    this.reverbSend.gain.setTargetAtTime(rev, now, tc);
    this.delaySend.gain.setTargetAtTime(del, now, tc);

    const beatSec = 60 / bpm;
    this.delayL.delayTime.setTargetAtTime(beatSec * 0.75, now, 0.15); // dotted 8th
    this.delayR.delayTime.setTargetAtTime(beatSec * 0.5, now, 0.15);  // 8th
  }

  setOverride(key, value) {
    this.overrides[key] = value;
    if (this.jam) this._applyContinuousParams(this.jam, false);
  }

  setMute(stem, muted) {
    this.mutes[stem] = muted;
  }

  async start() {
    this.init();
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (this.isPlaying) return;
    this.isPlaying = true;
    this.currentStep = 0;
    this.barIndex = 0;
    this.sectionBar = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.06;
    this.timerId = setInterval(() => this._scheduler(), 25);
  }

  stop() {
    this.isPlaying = false;
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  _getCurrentChordEntry(barIdx) {
    const prog = this._getActiveProgression();
    const totalBars = this._getTotalBars(prog);
    const pos = barIdx % totalBars;
    let acc = 0;
    for (let i = 0; i < prog.length; i++) {
      const b = prog[i].bars || 1;
      if (pos < acc + b) return { chord: prog[i].chord, bars: b, index: i, pos, totalBars };
      acc += b;
    }
    return { chord: prog[0].chord, bars: 1, index: 0, pos: 0, totalBars };
  }

  _scheduler() {
    if (!this.isPlaying || !this.jam) return;
    const scheduleAheadTime = 0.11;
    while (this.nextNoteTime < this.ctx.currentTime + scheduleAheadTime) {
      // Check quantized patch swap on beat (every 4 steps) or bar (step 0)
      if (this.pendingJam) {
        const q = this.pendingJam.quantize || 'beat';
        const onBar = this.currentStep === 0;
        const onBeat = this.currentStep % 4 === 0;
        if ((q === 'bar' && onBar) || (q === 'beat' && onBeat) || q === 'now') {
          this.jam = this.pendingJam;
          this.pendingJam = null;
          this._applyContinuousParams(this.jam, false);
          this.onPatchApplied(this.jam, false);
        }
      }

      // Check bar-quantized section switch or sequence advance at start of bar
      if (this.currentStep === 0) {
        const sections = this.jam?.sections || [];
        if (this.pendingSectionIdx !== null && sections.length) {
          this.activeSectionIdx = Math.max(0, Math.min(sections.length - 1, this.pendingSectionIdx));
          this.pendingSectionIdx = null;
          this.sectionBar = 0;
          const ci = this.songChain.indexOf(this.activeSectionIdx);
          if (ci !== -1) this.chainPos = ci;
          this.onSectionChange({ active: this.activeSectionIdx, pending: null, sectionBar: 0 });
        } else if (this.loopMode === 'sequence' && sections.length) {
          const totalBars = this._getTotalBars(this._getActiveProgression());
          if (this.sectionBar >= totalBars) {
            this.sectionBar = 0;
            if (this.songChain.length > 0) {
              this.chainPos = (this.chainPos + 1) % this.songChain.length;
              this.activeSectionIdx = this.songChain[this.chainPos] % sections.length;
            } else {
              this.activeSectionIdx = (this.activeSectionIdx + 1) % sections.length;
            }
            this.onSectionChange({ active: this.activeSectionIdx, pending: null, sectionBar: 0 });
          }
        }
      }

      this._scheduleStep(this.currentStep, this.sectionBar, this.nextNoteTime);
      this._advanceStep();
    }
  }

  _advanceStep() {
    const bpm = this.jam?.bpm || 120;
    const swing = Math.max(0, Math.min(0.45, this.jam?.swing || 0));
    const sixteenth = 60 / bpm / 4;
    // Apply swing to odd 16th steps
    const isEven = this.currentStep % 2 === 0;
    const stepDur = isEven ? sixteenth * (1 + swing) : sixteenth * (1 - swing);
    this.nextNoteTime += stepDur;

    this.currentStep++;
    if (this.currentStep >= 16) {
      this.currentStep = 0;
      this.barIndex++;
      this.sectionBar++;
    }
  }

  _scheduleStep(step, barIdx, time) {
    const jam = this.jam;
    const bpm = jam.bpm || 120;
    const stepSec = 60 / bpm / 4;
    const chordEntry = this._getCurrentChordEntry(barIdx);
    const parsedChord = parseChord(chordEntry.chord, jam.chords?.octave ?? 4);

    // Schedule UI beat callback close to audio time
    const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000);
    setTimeout(() => {
      if (!this.isPlaying) return;
      this.onStep({
        step,
        beat: Math.floor(step / 4),
        bar: barIdx,
        sectionIdx: this.activeSectionIdx,
        pendingSectionIdx: this.pendingSectionIdx,
        chord: chordEntry.chord,
        chordIndex: chordEntry.index,
        barPos: chordEntry.pos,
        totalBars: chordEntry.totalBars,
        pending: Boolean(this.pendingJam),
      });
    }, delayMs);

    // 1. DRUMS & PERCUSSION
    if (jam.drums?.enabled !== false) {
      const pats = jam.drums?.patterns || {};
      const drumVol = jam.drums?.volume ?? 0.9;
      const coreDrums = ['kick', 'snare', 'clap', 'hat', 'openHat'];
      const percDrums = ['tambourine', 'shaker', 'cowbell', 'rim'];

      for (const name of coreDrums) {
        if (this.mutes.drums) continue;
        const pat = pats[name];
        if (!pat) continue;
        const vel = parseStepVelocity(pat[step % pat.length]);
        if (vel > 0) {
          this._playDrum(name, time, vel * drumVol);
          if (name === 'kick') this._triggerSidechain(time, jam.master?.sidechain ?? 0.4);
          this._emitVisual(delayMs, { type: name === 'kick' ? 'kick' : 'drum', name, vel });
        }
      }
      for (const name of percDrums) {
        if (this.mutes.perc) continue;
        const pat = pats[name];
        if (!pat) continue;
        const vel = parseStepVelocity(pat[step % pat.length]);
        if (vel > 0) {
          this._playDrum(name, time, vel * drumVol);
          this._emitVisual(delayMs, { type: 'perc', name, vel });
        }
      }
    }

    // 2. BASS
    if (jam.bass?.enabled !== false && !this.mutes.bass) {
      const b = jam.bass;
      const events = (b.pattern || []).filter((e) => e.step === step);
      for (const ev of events) {
        let midi;
        if (ev.note) {
          midi = parseNoteName(ev.note);
        } else {
          const deg = ev.degree ?? 0;
          const octShift = (ev.oct ?? 0) * 12;
          const intervals = parsedChord.intervals || [0, 4, 7];
          const semiOffset = deg === 0 ? 0 : intervals[deg % intervals.length];
          const baseOct = b.octave ?? 2;
          midi = (baseOct + 1) * 12 + parsedChord.bassSemi + semiOffset + octShift;
        }
        if (midi != null) {
          const dur = (ev.dur ?? 0.5) * stepSec * 4;
          const vel = (ev.vel ?? 0.85) * (b.volume ?? 0.8);
          this._playBass(b.instrument || 'disco-octave', midi, time, dur, vel, b.filterCutoff ?? 1800);
          this._emitVisual(delayMs, { type: 'bass', midi, vel });
        }
      }
    }

    // 3. CHORDS
    if (jam.chords?.enabled !== false && !this.mutes.chords) {
      const c = jam.chords;
      const rhythm = c.rhythm || 'X...............';
      const vel = parseStepVelocity(rhythm[step % rhythm.length]);
      if (vel > 0) {
        const dur = (c.duration ?? 0.7) * stepSec * 4;
        const gain = vel * (c.volume ?? 0.65);
        this._playChord(c.instrument || 'rhodes', parsedChord.notes, time, dur, gain);
        this._emitVisual(delayMs, { type: 'chord', chord: chordEntry.chord, vel });
      }
    }

    // 4. LEAD / ARP
    if (jam.lead?.enabled !== false && !this.mutes.lead) {
      const l = jam.lead;
      const events = (l.pattern || []).filter((e) => e.step === step);
      for (const ev of events) {
        let midi;
        if (ev.note) {
          midi = parseNoteName(ev.note);
        } else {
          const deg = ev.degree ?? 0;
          const octShift = (ev.oct ?? 0) * 12;
          const intervals = parsedChord.intervals || [0, 4, 7, 10];
          const semiOffset = intervals[deg % intervals.length];
          const baseOct = l.octave ?? 5;
          midi = (baseOct + 1) * 12 + parsedChord.rootSemi + semiOffset + octShift;
        }
        if (midi != null) {
          const dur = (ev.dur ?? 0.6) * stepSec * 4;
          const vel = (ev.vel ?? 0.75) * (l.volume ?? 0.55);
          this._playLead(l.instrument || 'disco-lead', midi, time, dur, vel);
          this._emitVisual(delayMs, { type: 'lead', midi, vel });
        }
      }
    }
  }

  _emitVisual(delayMs, payload) {
    setTimeout(() => {
      if (this.isPlaying) this.onTrigger(payload);
    }, delayMs);
  }

  _triggerSidechain(time, amount) {
    if (!amount || amount <= 0.01) return;
    const minGain = Math.max(0.15, 1 - amount * 0.75);
    const g = this.musicBus.gain;
    g.cancelScheduledValues(time);
    g.setValueAtTime(1.0, time);
    g.linearRampToValueAtTime(minGain, time + 0.012);
    g.exponentialRampToValueAtTime(1.0, time + 0.24);
  }

  // ==================== DRUM SYNTHESIS ====================
  _playDrum(name, time, vel) {
    const ctx = this.ctx;
    if (name === 'kick') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(155, time);
      osc.frequency.exponentialRampToValueAtTime(46, time + 0.075);
      osc.frequency.exponentialRampToValueAtTime(34, time + 0.28);
      g.gain.setValueAtTime(vel * 1.15, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.34);
      osc.connect(g);
      g.connect(this.drumBus);
      osc.start(time);
      osc.stop(time + 0.36);

      // Punchy click transient
      const click = ctx.createOscillator();
      const cg = ctx.createGain();
      click.type = 'triangle';
      click.frequency.setValueAtTime(900, time);
      click.frequency.exponentialRampToValueAtTime(120, time + 0.018);
      cg.gain.setValueAtTime(vel * 0.35, time);
      cg.gain.exponentialRampToValueAtTime(0.001, time + 0.02);
      click.connect(cg);
      cg.connect(this.drumBus);
      click.start(time);
      click.stop(time + 0.025);
    } else if (name === 'snare') {
      // Tone body
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(210, time);
      osc.frequency.exponentialRampToValueAtTime(110, time + 0.09);
      og.gain.setValueAtTime(vel * 0.5, time);
      og.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
      osc.connect(og);
      og.connect(this.drumBus);
      osc.start(time);
      osc.stop(time + 0.16);

      // Crisp snare wires noise
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'highpass';
      bp.frequency.value = 1200;
      const ng = ctx.createGain();
      ng.gain.setValueAtTime(vel * 0.55, time);
      ng.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
      src.connect(bp);
      bp.connect(ng);
      ng.connect(this.drumBus);
      ng.connect(this.reverbSend);
      src.start(time);
      src.stop(time + 0.2);
    } else if (name === 'clap') {
      // Classic 3-burst disco handclap
      [0, 0.012, 0.024].forEach((offset, idx) => {
        const src = ctx.createBufferSource();
        src.buffer = this.noiseBuffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1450;
        bp.Q.value = 1.6;
        const g = ctx.createGain();
        const dur = idx === 2 ? 0.19 : 0.025;
        g.gain.setValueAtTime(vel * 0.48, time + offset);
        g.gain.exponentialRampToValueAtTime(0.001, time + offset + dur);
        src.connect(bp);
        bp.connect(g);
        g.connect(this.drumBus);
        if (idx === 2) g.connect(this.reverbSend);
        src.start(time + offset);
        src.stop(time + offset + dur + 0.02);
      });
    } else if (name === 'hat' || name === 'openHat') {
      const isOpen = name === 'openHat';
      const dur = isOpen ? 0.26 : 0.055;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * (isOpen ? 0.28 : 0.22), time);
      g.gain.exponentialRampToValueAtTime(0.001, time + dur);
      src.connect(hp);
      hp.connect(g);
      g.connect(this.drumBus);
      src.start(time);
      src.stop(time + dur + 0.02);
    } else if (name === 'tambourine') {
      // Bright metallic jingle burst
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 9400;
      bp.Q.value = 3.2;
      const g = ctx.createGain();
      g.gain.setValueAtTime(vel * 0.26, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.11);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.drumBus);
      g.connect(this.reverbSend);
      src.start(time);
      src.stop(time + 0.13);

      // Jingle ring shimmer
      const osc = ctx.createOscillator();
      const og = ctx.createGain();
      osc.type = 'square';
      osc.frequency.value = 5420;
      og.gain.setValueAtTime(vel * 0.04, time);
      og.gain.exponentialRampToValueAtTime(0.0005, time + 0.08);
      osc.connect(og);
      og.connect(this.drumBus);
      osc.start(time);
      osc.stop(time + 0.09);
    } else if (name === 'shaker') {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 6200;
      bp.Q.value = 1.8;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, time);
      g.gain.linearRampToValueAtTime(vel * 0.18, time + 0.018);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.07);
      src.connect(bp);
      bp.connect(g);
      g.connect(this.drumBus);
      src.start(time);
      src.stop(time + 0.08);
    } else if (name === 'cowbell') {
      // Classic 808 dual-square cowbell
      [540, 800].forEach((freq) => {
        const osc = ctx.createOscillator();
        const bp = ctx.createBiquadFilter();
        const g = ctx.createGain();
        osc.type = 'square';
        osc.frequency.value = freq;
        bp.type = 'bandpass';
        bp.frequency.value = 700;
        bp.Q.value = 2.5;
        g.gain.setValueAtTime(vel * 0.22, time);
        g.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
        osc.connect(bp);
        bp.connect(g);
        g.connect(this.drumBus);
        osc.start(time);
        osc.stop(time + 0.2);
      });
    } else if (name === 'rim') {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1650, time);
      osc.frequency.exponentialRampToValueAtTime(420, time + 0.02);
      g.gain.setValueAtTime(vel * 0.35, time);
      g.gain.exponentialRampToValueAtTime(0.001, time + 0.035);
      osc.connect(g);
      g.connect(this.drumBus);
      osc.start(time);
      osc.stop(time + 0.04);
    }
  }

  // ==================== KARPLUS-STRONG GUITAR ====================
  _playGuitarPluck(midi, time, dur, vel, { brightness = 0.48, damping = 0.994, isBass = false } = {}) {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const totalDur = Math.min(3.5, Math.max(0.6, dur + (isBass ? 1.1 : 0.9)));
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * totalDur);
    const buf = ctx.createBuffer(1, len, sr);
    const data = buf.getChannelData(0);

    // Delay line length = 1 period of fundamental
    const period = Math.max(2, Math.round(sr / freq));
    const ring = new Float32Array(period);
    // Warm finger-plucked initial excitation (band-limited noise)
    let lp = 0;
    for (let i = 0; i < period; i++) {
      const n = Math.random() * 2 - 1;
      lp = lp + (n - lp) * (isBass ? brightness * 0.65 : brightness);
      ring[i] = lp;
    }

    let idx = 0;
    let prev = 0;
    const damp = isBass ? Math.min(0.9965, damping + 0.002) : damping;
    for (let i = 0; i < len; i++) {
      const sample = ring[idx];
      data[i] = sample;
      // Low-pass averaging feedback mimics string energy loss on acoustic wood
      const next = (sample + prev) * 0.5 * damp;
      prev = sample;
      ring[idx] = next;
      idx++;
      if (idx >= period) idx = 0;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;

    // Gentle acoustic guitar body warmth
    const body = ctx.createBiquadFilter();
    body.type = 'peaking';
    body.frequency.value = isBass ? 115 : 220;
    body.Q.value = 1.6;
    body.gain.value = isBass ? 4.5 : 2.5;

    const tone = ctx.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = isBass ? 2200 : 4800;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(vel * (isBass ? 0.92 : 0.78), time + 0.006);
    g.gain.setValueAtTime(vel * (isBass ? 0.85 : 0.7), time + Math.max(0.05, totalDur * 0.55));
    g.gain.exponentialRampToValueAtTime(0.001, time + totalDur);

    src.connect(body);
    body.connect(tone);
    tone.connect(g);
    g.connect(this.musicBus);
    g.connect(this.reverbSend);

    src.start(time);
    src.stop(time + totalDur + 0.05);
  }

  // ==================== BASS SYNTHESIS ====================
  _playBass(instrument, midi, time, dur, vel, cutoff = 1800) {
    if (instrument === 'acoustic-guitar') {
      this._playGuitarPluck(midi, time, dur, vel, { brightness: 0.42, damping: 0.9955, isBass: true });
      return;
    }
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();

    filter.type = 'lowpass';

    if (instrument === 'acid-303') {
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      osc1.frequency.value = freq;
      osc2.frequency.value = freq;
      filter.Q.value = 10;
      filter.frequency.setValueAtTime(cutoff * 2.4, time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(180, cutoff * 0.28), time + Math.min(dur, 0.22));
    } else if (instrument === 'sub-moog') {
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.value = freq;
      osc2.frequency.value = freq * 2;
      filter.Q.value = 1.5;
      filter.frequency.setValueAtTime(cutoff * 0.8, time);
      filter.frequency.exponentialRampToValueAtTime(220, time + dur);
    } else if (instrument === 'funk-slap') {
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      osc1.frequency.value = freq;
      osc2.frequency.value = freq * 1.003;
      filter.Q.value = 4.2;
      filter.frequency.setValueAtTime(cutoff * 2.6, time);
      filter.frequency.exponentialRampToValueAtTime(340, time + 0.14);
    } else {
      // disco-octave / warm-synth
      osc1.type = 'sawtooth';
      osc2.type = 'square';
      osc1.frequency.value = freq;
      osc2.frequency.value = freq * 0.5; // warm sub octave
      filter.Q.value = 3.0;
      filter.frequency.setValueAtTime(cutoff * 1.8, time);
      filter.frequency.exponentialRampToValueAtTime(Math.max(240, cutoff * 0.35), time + Math.min(dur, 0.25));
    }

    const osc2Gain = ctx.createGain();
    osc2Gain.gain.value = instrument === 'sub-moog' ? 0.35 : 0.45;

    g.gain.setValueAtTime(0.001, time);
    g.gain.linearRampToValueAtTime(vel * 0.42, time + 0.008);
    g.gain.setValueAtTime(vel * 0.36, time + Math.max(0.02, dur * 0.75));
    g.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.05);

    osc1.connect(filter);
    osc2.connect(osc2Gain);
    osc2Gain.connect(filter);
    filter.connect(g);
    g.connect(this.musicBus);

    osc1.start(time);
    osc2.start(time);
    osc1.stop(time + dur + 0.08);
    osc2.stop(time + dur + 0.08);
  }

  // ==================== CHORD / KEYBOARD SYNTHESIS ====================
  _playChord(instrument, notes, time, dur, vel) {
    const perNoteVel = vel / Math.max(2, Math.sqrt(notes.length));
    for (let i = 0; i < notes.length; i++) {
      // Tiny strum offset for natural musicality
      const strum = instrument === 'funk-clav' || instrument === 'rhodes' ? i * 0.007 : 0;
      this._playPolyVoice(instrument, notes[i], time + strum, dur, perNoteVel, false);
    }
  }

  _playLead(instrument, midi, time, dur, vel) {
    this._playPolyVoice(instrument, midi, time, dur, vel, true);
  }

  playManualNote(midi, dur = 0.5) {
    if (!this.ctx) return;
    const inst = this.jam?.lead?.instrument || this.jam?.chords?.instrument || 'rhodes';
    this._playPolyVoice(inst, midi, this.ctx.currentTime + 0.005, dur, 0.65, true);
    this.onTrigger({ type: 'lead', midi, vel: 0.9 });
  }

  _playPolyVoice(instrument, midi, time, dur, vel, sendToDelay) {
    const ctx = this.ctx;
    const freq = midiToFreq(midi);
    const out = ctx.createGain();
    out.connect(this.musicBus);
    out.connect(this.reverbSend);
    if (sendToDelay) out.connect(this.delaySend);

    if (instrument === 'acoustic-guitar') {
      this._playGuitarPluck(midi, time, dur, vel, { brightness: 0.54, damping: 0.9935, isBass: false });
      return;
    }

    if (instrument === 'rhodes') {
      // Warm FM Electric Piano
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      carrier.type = 'sine';
      mod.type = 'sine';
      carrier.frequency.value = freq;
      mod.frequency.value = freq * 2.0; // tine harmonic
      modGain.gain.setValueAtTime(freq * 1.4, time);
      modGain.gain.exponentialRampToValueAtTime(freq * 0.08, time + 0.25);

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.34, time + 0.01);
      out.gain.exponentialRampToValueAtTime(vel * 0.14, time + dur * 0.7);
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.22);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(out);
      carrier.start(time);
      mod.start(time);
      carrier.stop(time + dur + 0.25);
      mod.stop(time + dur + 0.25);
    } else if (instrument === 'organ') {
      // Classic Hammond Drawbar Organ
      const drawbars = [
        { mult: 0.5, amp: 0.35 },
        { mult: 1.0, amp: 0.55 },
        { mult: 1.5, amp: 0.25 },
        { mult: 2.0, amp: 0.3 },
        { mult: 4.0, amp: 0.14 },
      ];
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3800;
      filter.connect(out);

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.26, time + 0.012);
      out.gain.setValueAtTime(vel * 0.24, time + dur);
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.08);

      drawbars.forEach(({ mult, amp }) => {
        const osc = ctx.createOscillator();
        const og = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq * mult;
        og.gain.value = amp;
        osc.connect(og);
        og.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.1);
      });
    } else if (instrument === 'disco-strings' || instrument === 'warm-pad') {
      const isPad = instrument === 'warm-pad';
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(isPad ? 1600 : 4200, time);
      filter.connect(out);

      const attack = isPad ? 0.18 : 0.06;
      const release = isPad ? 0.45 : 0.22;
      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.2, time + attack);
      out.gain.setValueAtTime(vel * 0.18, time + Math.max(attack, dur));
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + release);

      [-7, 0, 7].forEach((cents) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = cents;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + release + 0.03);
      });
    } else if (instrument === 'brass-stab') {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 2.0;
      filter.frequency.setValueAtTime(500, time);
      filter.frequency.exponentialRampToValueAtTime(4200, time + 0.045);
      filter.frequency.exponentialRampToValueAtTime(1400, time + dur);
      filter.connect(out);

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.28, time + 0.025);
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.1);

      [-6, 6].forEach((cents) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = cents;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.12);
      });
    } else if (instrument === 'funk-clav' || instrument === 'pluck') {
      const osc = ctx.createOscillator();
      const filter = ctx.createBiquadFilter();
      osc.type = instrument === 'funk-clav' ? 'square' : 'triangle';
      osc.frequency.value = freq;
      filter.type = instrument === 'funk-clav' ? 'bandpass' : 'lowpass';
      filter.frequency.setValueAtTime(3400, time);
      filter.frequency.exponentialRampToValueAtTime(650, time + 0.14);
      filter.Q.value = instrument === 'funk-clav' ? 2.4 : 1.5;

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.34, time + 0.005);
      out.gain.exponentialRampToValueAtTime(0.001, time + Math.min(dur, 0.25) + 0.06);

      osc.connect(filter);
      filter.connect(out);
      osc.start(time);
      osc.stop(time + Math.min(dur, 0.25) + 0.08);
    } else if (instrument === 'bell-arp') {
      const carrier = ctx.createOscillator();
      const mod = ctx.createOscillator();
      const modGain = ctx.createGain();
      carrier.type = 'sine';
      mod.type = 'sine';
      carrier.frequency.value = freq;
      mod.frequency.value = freq * 3.5;
      modGain.gain.setValueAtTime(freq * 2.2, time);
      modGain.gain.exponentialRampToValueAtTime(10, time + 0.32);

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.28, time + 0.006);
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.35);

      mod.connect(modGain);
      modGain.connect(carrier.frequency);
      carrier.connect(out);
      carrier.start(time);
      mod.start(time);
      carrier.stop(time + dur + 0.38);
      mod.stop(time + dur + 0.38);
    } else if (instrument === 'flute') {
      const osc = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      lfo.frequency.value = 5.5;
      lfoGain.gain.value = 4.0;
      lfo.connect(lfoGain);
      lfoGain.connect(osc.frequency);

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.28, time + 0.045);
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.14);

      osc.connect(out);
      osc.start(time);
      lfo.start(time);
      osc.stop(time + dur + 0.16);
      lfo.stop(time + dur + 0.16);
    } else {
      // synth-poly / disco-lead / synth-lead
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.Q.value = 2.2;
      filter.frequency.setValueAtTime(4800, time);
      filter.frequency.exponentialRampToValueAtTime(1200, time + dur + 0.12);
      filter.connect(out);

      out.gain.setValueAtTime(0.001, time);
      out.gain.linearRampToValueAtTime(vel * 0.24, time + 0.015);
      out.gain.exponentialRampToValueAtTime(0.001, time + dur + 0.18);

      [-5, 5].forEach((cents) => {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.value = freq;
        osc.detune.value = cents;
        osc.connect(filter);
        osc.start(time);
        osc.stop(time + dur + 0.2);
      });
    }
  }
}
