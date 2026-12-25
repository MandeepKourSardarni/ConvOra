import { asset } from '../platform';
import { SpeechError } from './types';
import type { AudioProfile } from './vad';

/** Opens the microphone with the browser's echo and noise processing. */
export class AudioInput {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  private analyser?: AnalyserNode;
  private wave = new Uint8Array(0);
  rate = 48000;

  constructor(private profile: AudioProfile, private onBlock: ((b: Float32Array) => void) | null, private onLost: () => void) {}

  async open() {
    if (!navigator.mediaDevices?.getUserMedia) throw new SpeechError('unsupported', 'This browser cannot use the microphone here. Open ConvOra over https.');
    const ctx = this.ctx ??= new AudioContext();
    void ctx.resume();
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: this.profile.noiseSuppression, autoGainControl: this.profile.autoGain, channelCount: 1 },
      });
    } catch (e) {
      this.close();
      const name = (e as DOMException).name;
      if (name === 'NotAllowedError' || name === 'SecurityError') throw new SpeechError('denied', 'Microphone access is blocked for this site.');
      if (name === 'NotFoundError') throw new SpeechError('no-mic', 'No microphone was found.');
      throw new SpeechError('interrupted', 'The microphone could not be opened. Another app may be using it.');
    }
    this.rate = ctx.sampleRate;
    const src = ctx.createMediaStreamSource(this.stream);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass'; hp.frequency.value = this.profile.highpassHz;
    const an = this.analyser = ctx.createAnalyser();
    an.fftSize = 1024; an.smoothingTimeConstant = 0.6;
    this.wave = new Uint8Array(an.fftSize);
    src.connect(hp).connect(an);
    if (this.onBlock) {
      await ctx.audioWorklet.addModule(asset('worklets/pcm-worklet.js'));
      const node = this.node = new AudioWorkletNode(ctx, 'pcm-tap', { numberOfOutputs: 1 });
      node.port.onmessage = (e) => this.onBlock?.(e.data);
      const mute = ctx.createGain(); mute.gain.value = 0;
      hp.connect(node).connect(mute).connect(ctx.destination); // Safari only runs connected nodes
    }
    const track = this.stream.getAudioTracks()[0];
    track.onended = () => this.onLost();
    ctx.onstatechange = () => { if ((ctx.state as string) === 'interrupted') this.onLost(); };
  }

  /** Current waveform samples (-1..1), or null when closed. */
  samples(n: number): Float32Array | null {
    if (!this.analyser) return null;
    this.analyser.getByteTimeDomainData(this.wave as Uint8Array<ArrayBuffer>);
    const out = new Float32Array(n), step = this.wave.length / n;
    for (let i = 0; i < n; i++) out[i] = (this.wave[Math.floor(i * step)] - 128) / 128;
    return out;
  }

  /** True when the system silenced the track, which iOS does after playback. */
  get dead() {
    const t = this.stream?.getAudioTracks()[0];
    return !t || t.muted || t.readyState === 'ended' || this.ctx?.state !== 'running';
  }

  close() {
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    if (this.node) this.node.port.onmessage = null;
    if (this.ctx) { this.ctx.onstatechange = null; void this.ctx.close().catch(() => {}); }
    this.ctx = this.stream = this.node = this.analyser = undefined;
  }
}
