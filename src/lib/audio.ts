/**
 * Tactical Audio Engine — singleton for sound effects.
 * 
 * Wraps Web Audio API with tactical sound effects.
 * Manages mute state and ensures audio context is initialized
 * (required by browser autoplay policies).
 */

export type SoundEffect =
  | 'click'
  | 'alert'
  | 'success'
  | 'error'
  | 'scan'
  | 'lock'
  | 'unlock'
  | 'toggleOn'
  | 'toggleOff'
  | 'shaderSwitch'
  | 'bootComplete'
  | 'bootTick'
  | 'bootLoad'
  | 'bootConnect'
  | 'bootReady'
  | 'bootOk'
  | 'bootSeparator'
  | 'bootSweep';

interface TacticalAudio {
  muted: boolean;
  toggleMute(): boolean;
  play(effect: SoundEffect): void;
  startAmbient(): void;
  stopAmbient(): void;
}

let audioContext: AudioContext | null = null;
let initialized = false;
let ambientOscillator: OscillatorNode | null = null;
let ambientGain: GainNode | null = null;

function getAudioContext(): AudioContext {
  if (!audioContext) {
    const AudioContextConstructor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioContext = new AudioContextConstructor();
  }
  return audioContext;
}

/**
 * Create a simple beep tone using Web Audio API.
 * Used as fallback when sound assets aren't available.
 */
function createBeep(frequency: number, duration: number): AudioBuffer {
  const ctx = getAudioContext();
  const sampleRate = ctx.sampleRate;
  const frameCount = (sampleRate * duration) / 1000;
  const audioBuffer = ctx.createBuffer(1, frameCount, sampleRate);
  const data = audioBuffer.getChannelData(0);

  const omega = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < frameCount; i++) {
    data[i] = Math.sin(omega * i) * (1 - i / frameCount); // Fade out to avoid clicks
  }
  return audioBuffer;
}

/**
 * Play a beep tone through Web Audio API.
 */
function playBeep(frequency: number, duration: number) {
  if (!tacticalAudio.muted) {
    try {
      const ctx = getAudioContext();
      const buffer = createBeep(frequency, duration);
      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();
      
      source.buffer = buffer;
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      gainNode.gain.value = 0.3; // Moderate volume
      
      source.start(ctx.currentTime);
    } catch (e) {
      console.warn('Audio playback failed:', e);
    }
  }
}

/**
 * Sound effect definitions — frequency (Hz) and duration (ms).
 * These are tactical sounds appropriate for a tactical intelligence interface.
 */
const SOUND_MAP: Record<SoundEffect, { freq: number; duration: number }> = {
  click: { freq: 800, duration: 100 },        // UI click — mid tone
  alert: { freq: 1200, duration: 150 },       // Warning alert — higher pitch
  success: { freq: 600, duration: 200 },      // Success — lower, longer
  error: { freq: 300, duration: 150 },        // Error — low frequency
  scan: { freq: 900, duration: 80 },          // Scanning sweep — brief
  lock: { freq: 1000, duration: 120 },        // Target lock — snappy
  unlock: { freq: 600, duration: 100 },       // Unlock — softer
  toggleOn: { freq: 950, duration: 110 },     // Toggle on — bright confirmation
  toggleOff: { freq: 650, duration: 90 },     // Toggle off — softer decline
  shaderSwitch: { freq: 880, duration: 130 }, // Shader mode switch — smooth transition
  bootComplete: { freq: 540, duration: 200 }, // Boot complete — success tone
  bootTick: { freq: 700, duration: 70 },
  bootLoad: { freq: 850, duration: 90 },
  bootConnect: { freq: 980, duration: 110 },
  bootReady: { freq: 520, duration: 180 },
  bootOk: { freq: 760, duration: 140 },
  bootSeparator: { freq: 420, duration: 80 },
  bootSweep: { freq: 1100, duration: 180 },
};

/**
 * Global tactical audio singleton.
 * Ensures only one audio context exists and manages mute state.
 */
export const tacticalAudio: TacticalAudio = {
  muted: false,

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.muted) {
      this.stopAmbient();
    }
    return this.muted;
  },

  play(effect: SoundEffect): void {
    if (this.muted) return;

    // Warm up audio context on first user gesture
    if (!initialized) {
      try {
        const ctx = getAudioContext();
        if (ctx.state === 'suspended') {
          ctx.resume().catch(() => console.warn('Audio context resume failed'));
        }
        initialized = true;
      } catch (e) {
        console.warn('Audio context initialization failed:', e);
        return;
      }
    }

    const sound = SOUND_MAP[effect];
    if (sound) {
      playBeep(sound.freq, sound.duration);
    }
  },

  startAmbient(): void {
    if (this.muted || ambientOscillator) return;

    try {
      const ctx = getAudioContext();
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = 'triangle';
      osc.frequency.value = 45;
      gain.gain.value = 0.015;

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();

      ambientOscillator = osc;
      ambientGain = gain;
    } catch (e) {
      console.warn('Ambient audio start failed:', e);
    }
  },

  stopAmbient(): void {
    try {
      if (ambientOscillator) {
        ambientOscillator.stop();
        ambientOscillator.disconnect();
      }
      if (ambientGain) {
        ambientGain.disconnect();
      }
    } catch {
      // best-effort cleanup
    } finally {
      ambientOscillator = null;
      ambientGain = null;
    }
  },
};

