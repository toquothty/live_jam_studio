// 60fps Audio-Reactive 3D Neon Visualizer (Zero External Dependencies)

export class NeonVisualizer {
  constructor(canvas, getAnalyser) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.getAnalyser = getAnalyser;

    this.config = {
      mode: 'disco-tunnel',
      palette: ['#ff2a85', '#00f0ff', '#ffe600', '#8a2be2'],
      bg: '#070412',
      speed: 1.0,
      intensity: 1.0,
    };

    this.time = 0;
    this.kickPulse = 0;
    this.chordBloom = 0;
    this.leadSpark = 0;
    this.freqData = new Uint8Array(128);

    // 3D particles / highway notes / floating blocks
    this.stars = Array.from({ length: 140 }, () => ({
      x: (Math.random() - 0.5) * 4,
      y: (Math.random() - 0.5) * 4,
      z: Math.random() * 6 + 0.2,
      colorIdx: Math.floor(Math.random() * 4),
    }));

    this.highwayBlocks = [];
    this.floatingBlocks = Array.from({ length: 24 }, (_, i) => ({
      angle: (i / 24) * Math.PI * 2,
      radius: 1.15 + (i % 3) * 0.38,
      z: (i / 24) * 8 + 0.5,
      size: 0.12 + (i % 4) * 0.04,
      spin: (Math.random() - 0.5) * 2,
      colorIdx: i % 4,
    }));

    this._resize();
    window.addEventListener('resize', () => this._resize());
    this._loop = this._loop.bind(this);
    requestAnimationFrame(this._loop);
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.floor(this.w * dpr);
    this.canvas.height = Math.floor(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  setConfig(visuals) {
    if (!visuals) return;
    this.config = {
      ...this.config,
      ...visuals,
      palette: visuals.palette?.length ? visuals.palette : this.config.palette,
    };
  }

  onTrigger(ev) {
    const intensity = this.config.intensity ?? 1.0;
    if (ev.type === 'kick') {
      this.kickPulse = Math.min(1.5, this.kickPulse + 0.95 * intensity);
      this.highwayBlocks.push({ lane: 0, z: 7.5, colorIdx: 0, size: 0.28, vel: ev.vel });
    } else if (ev.type === 'bass') {
      this.highwayBlocks.push({ lane: 1, z: 7.5, colorIdx: 1, size: 0.22, vel: ev.vel });
    } else if (ev.type === 'chord') {
      this.chordBloom = Math.min(1.4, this.chordBloom + 0.85 * intensity);
      this.highwayBlocks.push({ lane: 2, z: 7.5, colorIdx: 2, size: 0.25, vel: ev.vel });
    } else if (ev.type === 'lead') {
      this.leadSpark = Math.min(1.4, this.leadSpark + 0.9 * intensity);
      this.highwayBlocks.push({ lane: 3, z: 7.5, colorIdx: 3, size: 0.22, vel: ev.vel });
    } else if (ev.type === 'drum' || ev.type === 'perc') {
      this.leadSpark = Math.min(1.2, this.leadSpark + 0.35 * intensity);
    }
    if (this.highwayBlocks.length > 80) {
      this.highwayBlocks.splice(0, this.highwayBlocks.length - 80);
    }
  }

  _project(x, y, z) {
    const fov = Math.min(this.w, this.h) * 0.72;
    const scale = fov / Math.max(0.15, z);
    return {
      x: this.w * 0.5 + x * scale,
      y: this.h * 0.5 + y * scale,
      scale,
    };
  }

  _getAudioEnergy() {
    const analyser = this.getAnalyser();
    if (!analyser) return { low: 0, mid: 0, high: 0, bins: this.freqData };
    analyser.getByteFrequencyData(this.freqData);
    let low = 0, mid = 0, high = 0;
    for (let i = 0; i < 12; i++) low += this.freqData[i];
    for (let i = 12; i < 48; i++) mid += this.freqData[i];
    for (let i = 48; i < 100; i++) high += this.freqData[i];
    return {
      low: low / (12 * 255),
      mid: mid / (36 * 255),
      high: high / (52 * 255),
      bins: this.freqData,
    };
  }

  _loop() {
    const dt = 0.016 * (this.config.speed ?? 1.0);
    this.time += dt;
    this.kickPulse *= 0.88;
    this.chordBloom *= 0.91;
    this.leadSpark *= 0.9;

    const energy = this._getAudioEnergy();
    const ctx = this.ctx;
    const pal = this.config.palette;

    // Slight motion trail clear
    ctx.fillStyle = this.config.bg || '#070412';
    ctx.globalAlpha = 0.32;
    ctx.fillRect(0, 0, this.w, this.h);
    ctx.globalAlpha = 1.0;

    // Subtle radial background glow pulsing on kick & chord
    const glow = ctx.createRadialGradient(
      this.w * 0.5, this.h * 0.5, 20,
      this.w * 0.5, this.h * 0.5, Math.max(this.w, this.h) * 0.65
    );
    glow.addColorStop(0, this._hexAlpha(pal[0], 0.14 + this.kickPulse * 0.16));
    glow.addColorStop(0.45, this._hexAlpha(pal[3] || pal[1], 0.08 + this.chordBloom * 0.1));
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, this.w, this.h);

    const mode = this.config.mode || 'disco-tunnel';
    if (mode === 'rhythm-highway') {
      this._drawRhythmHighway(ctx, pal, energy, dt);
    } else if (mode === 'neon-cubes') {
      this._drawNeonCubes(ctx, pal, energy, dt);
    } else if (mode === 'aurora-waves') {
      this._drawAuroraWaves(ctx, pal, energy, dt);
    } else {
      this._drawDiscoTunnel(ctx, pal, energy, dt);
    }

    requestAnimationFrame(this._loop);
  }

  _drawDiscoTunnel(ctx, pal, energy, dt) {
    const cx = this.w * 0.5;
    const cy = this.h * 0.5;

    // 1. Starfield rushing forward
    for (const s of this.stars) {
      s.z -= dt * (1.8 + this.kickPulse * 2.5);
      if (s.z <= 0.2) {
        s.z = 6.2;
        s.x = (Math.random() - 0.5) * 4.2;
        s.y = (Math.random() - 0.5) * 4.2;
      }
      const p = this._project(s.x, s.y, s.z);
      const r = Math.max(0.8, (1 - s.z / 6.2) * 3.2);
      ctx.fillStyle = pal[s.colorIdx % pal.length];
      ctx.globalAlpha = Math.max(0.1, 1 - s.z / 6.2);
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 2. Perspective Neon Floor Grid
    ctx.save();
    ctx.strokeStyle = this._hexAlpha(pal[1], 0.28 + energy.low * 0.35);
    ctx.lineWidth = 1.2;
    const floorY = 1.15;
    for (let x = -4; x <= 4; x += 0.65) {
      const p1 = this._project(x, floorY, 0.5);
      const p2 = this._project(x, floorY, 9.0);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    }
    const zOffset = (this.time * 2.4) % 0.8;
    for (let z = 0.6; z < 9.0; z += 0.8) {
      const zz = z - zOffset;
      if (zz <= 0.25) continue;
      const pL = this._project(-4.2, floorY, zz);
      const pR = this._project(4.2, floorY, zz);
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.stroke();
    }
    ctx.restore();

    // 3. Rotating 3D Neon Octagon Tunnel Rings
    const ringCount = 14;
    const sides = 8;
    const tunnelOffset = (this.time * 2.2) % 1;
    for (let i = ringCount - 1; i >= 0; i--) {
      const z = (i + 1 - tunnelOffset) * 0.68;
      if (z < 0.22) continue;
      const radius = 1.28 + Math.sin(this.time * 1.5 + i * 0.5) * 0.08 + this.kickPulse * 0.14;
      const rot = this.time * 0.45 + i * 0.16;
      const col = pal[i % pal.length];
      const alpha = Math.max(0.08, 1 - z / (ringCount * 0.68));

      ctx.save();
      ctx.strokeStyle = this._hexAlpha(col, alpha * (0.65 + this.chordBloom * 0.35));
      ctx.lineWidth = Math.max(1, (1 - z / 9) * 3.5);
      ctx.shadowColor = col;
      ctx.shadowBlur = 14 * alpha;
      ctx.beginPath();
      for (let s = 0; s <= sides; s++) {
        const a = (s / sides) * Math.PI * 2 + rot;
        const pt = this._project(Math.cos(a) * radius, Math.sin(a) * radius, z);
        if (s === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 4. Floating Beat-Pulsing 3D Neon Blocks
    for (const b of this.floatingBlocks) {
      b.z -= dt * (1.7 + this.kickPulse * 1.8);
      if (b.z <= 0.35) b.z = 8.4;
      const ang = b.angle + this.time * 0.35;
      const r = b.radius + this.chordBloom * 0.18;
      const x = Math.cos(ang) * r;
      const y = Math.sin(ang) * r;
      const p = this._project(x, y, b.z);
      const sz = b.size * p.scale * (1 + this.kickPulse * 0.35);
      const col = pal[b.colorIdx % pal.length];

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(this.time * b.spin);
      ctx.strokeStyle = col;
      ctx.fillStyle = this._hexAlpha(col, 0.22);
      ctx.lineWidth = 1.6;
      ctx.shadowColor = col;
      ctx.shadowBlur = 12;
      ctx.fillRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.strokeRect(-sz * 0.5, -sz * 0.5, sz, sz);
      ctx.restore();
    }

    // 5. Center Audio Spectrum Halo (Disco Sun)
    const baseR = Math.min(this.w, this.h) * (0.11 + this.kickPulse * 0.035);
    const bars = 48;
    ctx.save();
    ctx.translate(cx, cy);
    for (let i = 0; i < bars; i++) {
      const a = (i / bars) * Math.PI * 2 + this.time * 0.3;
      const binVal = energy.bins[i % 64] / 255;
      const len = 10 + binVal * 95 * (this.config.intensity ?? 1);
      const col = pal[i % pal.length];
      ctx.strokeStyle = col;
      ctx.lineWidth = 3;
      ctx.shadowColor = col;
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * baseR, Math.sin(a) * baseR);
      ctx.lineTo(Math.cos(a) * (baseR + len), Math.sin(a) * (baseR + len));
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawRhythmHighway(ctx, pal, energy, dt) {
    // Retro synthwave sun
    const cx = this.w * 0.5;
    const horizonY = this.h * 0.44;
    const sunR = Math.min(this.w, this.h) * (0.16 + this.kickPulse * 0.025);
    const sunGrad = ctx.createLinearGradient(cx, horizonY - sunR, cx, horizonY + sunR * 0.4);
    sunGrad.addColorStop(0, pal[2] || '#ffe600');
    sunGrad.addColorStop(0.55, pal[0] || '#ff2a85');
    sunGrad.addColorStop(1, pal[3] || '#8a2be2');
    ctx.save();
    ctx.fillStyle = sunGrad;
    ctx.shadowColor = pal[0];
    ctx.shadowBlur = 35;
    ctx.beginPath();
    ctx.arc(cx, horizonY - sunR * 0.2, sunR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4-lane highway
    const floorY = 1.05;
    const laneXs = [-1.05, -0.35, 0.35, 1.05];
    ctx.save();
    ctx.strokeStyle = this._hexAlpha(pal[1], 0.45);
    ctx.lineWidth = 2;
    [-1.4, -0.7, 0, 0.7, 1.4].forEach((lx) => {
      const p1 = this._project(lx, floorY, 0.4);
      const p2 = this._project(lx, floorY, 8.5);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
    });
    const zOff = (this.time * 3.6) % 0.7;
    for (let z = 0.5; z < 8.5; z += 0.7) {
      const zz = z - zOff;
      if (zz <= 0.3) continue;
      const pL = this._project(-1.4, floorY, zz);
      const pR = this._project(1.4, floorY, zz);
      ctx.strokeStyle = this._hexAlpha(pal[3] || pal[0], 0.3);
      ctx.beginPath();
      ctx.moveTo(pL.x, pL.y);
      ctx.lineTo(pR.x, pR.y);
      ctx.stroke();
    }
    ctx.restore();

    // Streaming beat blocks on the 4 lanes
    for (let i = this.highwayBlocks.length - 1; i >= 0; i--) {
      const blk = this.highwayBlocks[i];
      blk.z -= dt * 3.8;
      if (blk.z < 0.32) {
        this.highwayBlocks.splice(i, 1);
        continue;
      }
      const x = laneXs[blk.lane % 4];
      const p = this._project(x, floorY - 0.08, blk.z);
      const w = 0.46 * p.scale;
      const h = (0.14 + blk.vel * 0.14) * p.scale;
      const col = pal[blk.colorIdx % pal.length];
      ctx.save();
      ctx.fillStyle = this._hexAlpha(col, 0.85);
      ctx.shadowColor = col;
      ctx.shadowBlur = 18;
      ctx.fillRect(p.x - w * 0.5, p.y - h, w, h);
      ctx.restore();
    }

    // Spectrum mountains on horizon
    const bars = 40;
    const span = this.w * 0.9;
    const startX = (this.w - span) * 0.5;
    for (let i = 0; i < bars; i++) {
      const v = energy.bins[i % 56] / 255;
      const h = v * 120;
      const x = startX + (i / bars) * span;
      ctx.fillStyle = this._hexAlpha(pal[i % pal.length], 0.55);
      ctx.fillRect(x, horizonY - h, span / bars - 4, h);
    }
  }

  _drawNeonCubes(ctx, pal, energy, dt) {
    // Orbiting 3D wireframe cubes around a pulsing bass core
    const cx = this.w * 0.5;
    const cy = this.h * 0.5;

    // Pulsing center core
    const coreR = 55 + this.kickPulse * 48 + energy.low * 40;
    ctx.save();
    ctx.strokeStyle = pal[0];
    ctx.lineWidth = 3;
    ctx.shadowColor = pal[0];
    ctx.shadowBlur = 24;
    ctx.beginPath();
    ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    const cubeVerts = [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    ];
    const edges = [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ];

    for (let c = 0; c < 10; c++) {
      const orbitA = this.time * (0.4 + (c % 3) * 0.18) + (c / 10) * Math.PI * 2;
      const orbitR = 1.1 + (c % 2) * 0.55 + this.chordBloom * 0.25;
      const ox = Math.cos(orbitA) * orbitR;
      const oy = Math.sin(orbitA * 1.2) * (orbitR * 0.65);
      const oz = 3.2 + Math.sin(orbitA) * 1.1;
      const sz = 0.22 + (c % 3) * 0.05 + this.kickPulse * 0.06;
      const rx = this.time * (0.9 + c * 0.1);
      const ry = this.time * (0.7 + c * 0.12);
      const col = pal[c % pal.length];

      const projected = cubeVerts.map(([vx, vy, vz]) => {
        // Rotate Y then X
        const x1 = vx * Math.cos(ry) - vz * Math.sin(ry);
        const z1 = vx * Math.sin(ry) + vz * Math.cos(ry);
        const y2 = vy * Math.cos(rx) - z1 * Math.sin(rx);
        const z2 = vy * Math.sin(rx) + z1 * Math.cos(rx);
        return this._project(ox + x1 * sz, oy + y2 * sz, oz + z2 * sz);
      });

      ctx.save();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 14;
      ctx.beginPath();
      for (const [a, b] of edges) {
        ctx.moveTo(projected[a].x, projected[a].y);
        ctx.lineTo(projected[b].x, projected[b].y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawAuroraWaves(ctx, pal, energy) {
    const ribbons = 6;
    for (let r = 0; r < ribbons; r++) {
      const col = pal[r % pal.length];
      ctx.save();
      ctx.strokeStyle = this._hexAlpha(col, 0.72);
      ctx.lineWidth = 3 + this.kickPulse * 2;
      ctx.shadowColor = col;
      ctx.shadowBlur = 22;
      ctx.beginPath();
      const baseY = this.h * (0.3 + (r / ribbons) * 0.42);
      for (let x = 0; x <= this.w; x += 14) {
        const nx = x / this.w;
        const bin = energy.bins[Math.floor(nx * 48)] / 255;
        const y =
          baseY +
          Math.sin(nx * 6 + this.time * (1.2 + r * 0.25) + r) * (34 + energy.low * 60) +
          Math.cos(nx * 11 - this.time * 0.9) * (16 + bin * 75);
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }
  }

  _hexAlpha(hex, alpha) {
    if (!hex || !hex.startsWith('#')) return `rgba(255,255,255,${alpha})`;
    const clean = hex.slice(1);
    const num = parseInt(clean.length === 3
      ? clean.split('').map((c) => c + c).join('')
      : clean, 16);
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r},${g},${b},${Math.max(0, Math.min(1, alpha))})`;
  }
}
