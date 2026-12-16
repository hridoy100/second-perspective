// Voice features measured in the browser while someone speaks (Speak buttons and the live voice chat): loudness, pitch,
// pitch range, how much of the time they were speaking, pauses and speaking rate. Only these numbers are kept. In the
// voice chat (`keepAudio`) it also holds the last minute of microphone audio in memory, so one turn can be cut out as a
// WAV for the tone label; nothing is saved. They describe how something was said, not what anyone feels: the study logs them, and the
// tone label (server, voice_tones) uses them alongside the recording.

export type VoiceFeatures = {
  seconds: number;
  /** Share of the time with speech (0-1). */
  speech_ratio: number;
  /** Silences of 0.6 s or more between stretches of speech. */
  pauses: number;
  longest_pause_s: number;
  /** Median loudness of speech, in dB below full scale (closer to 0 is louder). */
  loudness_db: number | null;
  /** How much the loudness moved (standard deviation, dB). */
  loudness_var_db: number | null;
  /** Median pitch of voiced speech (Hz). */
  pitch_hz: number | null;
  /** Pitch movement (standard deviation in semitones): low values sound flat or monotone. */
  pitch_range_st: number | null;
  words_per_min: number | null;
};

type Frame = { t: number; db: number; f0: number | null };

const FRAME_MS = 40;
const SPEECH_DB = -50; // quieter than this is treated as silence
const PAUSE_MS = 600;

export class ProsodyMeter {
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private buf: Float32Array<ArrayBuffer>;
  private frames: Frame[] = [];
  private timer: number;
  private chunks: { end: number; data: Float32Array }[] = [];
  private proc: ScriptProcessorNode | null = null;

  constructor(stream: MediaStream, keepAudio = false) {
    this.ctx = new AudioContext();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 2048;
    src.connect(this.analyser);
    this.buf = new Float32Array(this.analyser.fftSize);
    this.timer = window.setInterval(() => this.sample(), FRAME_MS);
    if (keepAudio) {
      // A silent tap (gain 0) so the processor runs without playing the microphone back.
      this.proc = this.ctx.createScriptProcessor(4096, 1, 1);
      const mute = this.ctx.createGain();
      mute.gain.value = 0;
      src.connect(this.proc);
      this.proc.connect(mute).connect(this.ctx.destination);
      this.proc.onaudioprocess = (e) => {
        this.chunks.push({ end: performance.now(), data: new Float32Array(e.inputBuffer.getChannelData(0)) });
        const keepMs = 60_000;
        while (this.chunks.length && performance.now() - this.chunks[0].end > keepMs) this.chunks.shift();
      };
    }
  }

  /** The audio between two points in time as 16 kHz mono WAV (needs `keepAudio`), or null if none is held. */
  wav(from: number, to: number): Blob | null {
    const rate = this.ctx.sampleRate;
    const parts = this.chunks.filter((c) => c.end >= from && c.end - (c.data.length / rate) * 1000 <= to);
    if (!parts.length) return null;
    const joined = new Float32Array(parts.reduce((n, c) => n + c.data.length, 0));
    let o = 0;
    for (const c of parts) {
      joined.set(c.data, o);
      o += c.data.length;
    }
    // Trim to [from, to], then resample to 16 kHz by linear interpolation.
    const startMs = parts[0].end - (parts[0].data.length / rate) * 1000;
    const a = Math.max(0, Math.floor(((from - startMs) / 1000) * rate));
    const b = Math.min(joined.length, Math.ceil(((to - startMs) / 1000) * rate));
    if (b - a < rate * 0.5) return null;
    const src = joined.subarray(a, b);
    const outLen = Math.floor((src.length * 16000) / rate);
    const pcm = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const x = (i * rate) / 16000, k = Math.floor(x), f = x - k;
      pcm[i] = (src[k] ?? 0) * (1 - f) + (src[k + 1] ?? src[k] ?? 0) * f;
    }
    return encodeWav(pcm, 16000);
  }

  private sample() {
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const rms = Math.sqrt(sum / this.buf.length);
    const db = rms > 0 ? 20 * Math.log10(rms) : -120;
    this.frames.push({ t: performance.now(), db, f0: db > SPEECH_DB ? pitch(this.buf, this.ctx.sampleRate) : null });
    if (this.frames.length > 15000) this.frames.splice(0, 5000); // ten minutes at most
  }

  /** A point in time to summarise from (performance.now()). */
  now() {
    return performance.now();
  }

  /** Features between two points in time (default: everything so far). `words` gives the speaking rate. */
  summary(from = 0, to = Infinity, words?: number): VoiceFeatures | null {
    const fs = this.frames.filter((f) => f.t >= from && f.t <= to);
    if (fs.length < 10) return null;
    const speech = fs.filter((f) => f.db > SPEECH_DB);
    const seconds = (fs[fs.length - 1].t - fs[0].t) / 1000;
    // Pauses: silent runs between the first and last speech frame.
    let pauses = 0, longest = 0, run = 0;
    const first = fs.findIndex((f) => f.db > SPEECH_DB);
    const last = fs.length - 1 - [...fs].reverse().findIndex((f) => f.db > SPEECH_DB);
    for (let i = Math.max(0, first); i <= last && first >= 0; i++) {
      if (fs[i].db <= SPEECH_DB) run += FRAME_MS;
      else {
        if (run >= PAUSE_MS) pauses++;
        longest = Math.max(longest, run);
        run = 0;
      }
    }
    const f0s = speech.map((f) => f.f0).filter((x): x is number => x !== null);
    const pitchHz = f0s.length >= 5 ? median(f0s) : null;
    const spoken = first >= 0 ? (fs[last].t - fs[first].t) / 1000 : 0;
    return {
      seconds: round(seconds, 1),
      speech_ratio: round(speech.length / fs.length, 2),
      pauses,
      longest_pause_s: round(longest / 1000, 1),
      loudness_db: speech.length ? round(median(speech.map((f) => f.db)), 1) : null,
      loudness_var_db: speech.length > 2 ? round(sd(speech.map((f) => f.db)), 1) : null,
      pitch_hz: pitchHz !== null ? Math.round(pitchHz) : null,
      pitch_range_st: pitchHz !== null ? round(sd(f0s.map((f) => 12 * Math.log2(f / pitchHz))), 1) : null,
      words_per_min: words && spoken > 2 ? Math.round((words / spoken) * 60) : null,
    };
  }

  stop() {
    window.clearInterval(this.timer);
    if (this.proc) this.proc.onaudioprocess = null;
    this.chunks = [];
    void this.ctx.close().catch(() => undefined);
  }
}

/** Pitch of one frame by autocorrelation, within the range of speaking voices (70-400 Hz), or null if unvoiced. */
function pitch(buf: Float32Array, rate: number): number | null {
  const minLag = Math.floor(rate / 400), maxLag = Math.floor(rate / 70);
  let best = 0, bestLag = -1, energy = 0;
  for (let i = 0; i < buf.length; i++) energy += buf[i] * buf[i];
  if (!energy) return null;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let c = 0;
    for (let i = 0; i + lag < buf.length; i++) c += buf[i] * buf[i + lag];
    if (c > best) {
      best = c;
      bestLag = lag;
    }
  }
  return bestLag > 0 && best / energy > 0.5 ? rate / bestLag : null;
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const sd = (xs: number[]) => {
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length);
};
const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/** A recording as 16 kHz mono WAV (at most `maxSeconds`), the format the tone model takes. */
export async function toWav(blob: Blob, maxSeconds = 60): Promise<Blob> {
  const ctx = new AudioContext();
  try {
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    const rate = 16000;
    const length = Math.min(decoded.duration, maxSeconds) * rate;
    const off = new OfflineAudioContext(1, Math.max(1, Math.floor(length)), rate);
    const src = off.createBufferSource();
    src.buffer = decoded;
    src.connect(off.destination);
    src.start();
    return encodeWav((await off.startRendering()).getChannelData(0), rate);
  } finally {
    void ctx.close().catch(() => undefined);
  }
}

/** Mono PCM samples (-1..1) as a 16-bit WAV file. */
function encodeWav(pcm: Float32Array, rate: number): Blob {
  const out = new DataView(new ArrayBuffer(44 + pcm.length * 2));
  const text = (o: number, s: string) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)));
  text(0, "RIFF"); out.setUint32(4, 36 + pcm.length * 2, true); text(8, "WAVE");
  text(12, "fmt "); out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
  text(36, "data"); out.setUint32(40, pcm.length * 2, true);
  pcm.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([out], { type: "audio/wav" });
}
