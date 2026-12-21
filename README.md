# live_jam_studio

An approachable, live-coded music studio in the browser—built as a low-friction stepping stone for people who want to feel, explore, and learn music without being intimidated by a full DAW.

Instead of wrestling with dozens of menus, plugins, and routing windows, you shape a live groove by changing simple musical ideas (chords, tempo, instruments, drum patterns, and visuals) in `jam.json`—by hand or together with an AI coding agent—and hear every change lock in seamlessly on the beat with zero audio dropout.

## Why This Exists
- **Zero DAW intimidation:** No installation, no VSTs, no complex mixer routing—just hit Play and start hearing how chords, rhythm, basslines, and timbre interact.
- **Instant feedback for learning music:** Change `"Dm7"` to `"Fm9"`, swap `"rhodes"` to `"organ"`, add a tambourine or swing, and immediately hear (and see) how the feel shifts on the next beat.
- **Built for AI-assisted live jamming:** Designed to work cleanly with live file-watching (e.g., inside Google Antigravity) so you can call out musical ideas conversationally and iterate in real time.

## Quick Start

Requires Node.js 18+ (zero external npm dependencies).

```bash
npm start
# or
node server.mjs
```

Open **http://127.0.0.1:3333** and click **Start Live Audio**.

## How Live Patching Works
- [server.mjs](server.mjs) serves the browser studio and watches [jam.json](jam.json).
- Every time `jam.json` is saved, the server streams the updated session over Server-Sent Events (`/events`).
- [public/audio-engine.js](public/audio-engine.js) smoothly ramps continuous FX (`filterCutoff`, `reverb`, `delay`, `volume`, `bpm`) and applies chord, instrument, and pattern updates cleanly on the next beat or bar (`"quantize": "beat" | "bar" | "now"`).
- [public/visualizer.js](public/visualizer.js) renders a 60fps audio-reactive 3D neon visualizer (`disco-tunnel`, `rhythm-highway`, `neon-cubes`, `aurora-waves`).

## Built-In Instruments & Controls
- **Chords / Lead:** `rhodes`, `organ`, `disco-strings`, `brass-stab`, `funk-clav`, `synth-poly`, `warm-pad`, `disco-lead`, `bell-arp`, `pluck`, `flute`
- **Bass:** `disco-octave`, `funk-slap`, `sub-moog`, `acid-303`, `warm-synth`
- **Drums & Percussion:** `kick`, `snare`, `clap`, `hat`, `openHat`, `tambourine`, `shaker`, `cowbell`, `rim`
- **Browser Controls:** Stem mutes (`Drums`, `Perc`, `Bass`, `Chords`, `Lead`), live master `Filter`, `Reverb`, `Vol`, `Space` to play/pause, and keys `A–K` to jam live over the track.
