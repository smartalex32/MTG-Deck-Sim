// Small synthesised table sounds. Nothing is loaded.
import { getSettings } from "../../app/settings.ts";

let audio: AudioContext | null = null;

function tone(at: number, from: number, to: number, length: number, volume: number, type: OscillatorType = "sine") {
  const oscillator = audio!.createOscillator();
  const gain = audio!.createGain();
  oscillator.type = type;
  oscillator.frequency.setValueAtTime(from, at);
  oscillator.frequency.exponentialRampToValueAtTime(to, at + length);
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  oscillator.connect(gain).connect(audio!.destination);
  oscillator.start(at);
  oscillator.stop(at + length);
}

function rustle(at: number, length: number, volume: number, pitch: number) {
  const { sampleRate } = audio!;
  const buffer = audio!.createBuffer(1, Math.ceil(sampleRate * length), sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 2;
  const source = audio!.createBufferSource();
  const filter = audio!.createBiquadFilter();
  const gain = audio!.createGain();
  source.buffer = buffer;
  filter.type = "bandpass";
  filter.frequency.value = pitch;
  gain.gain.value = volume;
  source.connect(filter).connect(gain).connect(audio!.destination);
  source.start(at);
}

const SOUNDS = {
  draw: (at: number) => rustle(at, 0.11, 0.16, 3200),
  play: (at: number) => { rustle(at, 0.09, 0.2, 1100); tone(at, 150, 70, 0.12, 0.12); },
  cast: (at: number) => { tone(at, 392, 588, 0.22, 0.035, "triangle"); rustle(at, 0.14, 0.1, 2000); },
  tap: (at: number) => rustle(at, 0.04, 0.12, 1800),
  hit: (at: number) => { tone(at, 170, 48, 0.24, 0.24); rustle(at, 0.1, 0.18, 500); },
  turn: (at: number) => { tone(at, 523, 523, 0.3, 0.05); tone(at + 0.09, 784, 784, 0.42, 0.05); },
};
export type Sound = keyof typeof SOUNDS;

export function play(sound: Sound) {
  // Browsers only allow audio after the first interaction with the page.
  if (!getSettings().sound || !navigator.userActivation?.hasBeenActive) return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
  SOUNDS[sound](audio.currentTime);
}
