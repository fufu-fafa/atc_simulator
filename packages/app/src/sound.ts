// Short tones for radio and warnings. Browsers only allow sound after the player has clicked something.
let audio: AudioContext | null = null;
export const sound = { on: true };
function tone(hz: number, at: number, seconds: number, volume: number, type: OscillatorType = 'sine') {
  if (!sound.on) return; audio ??= new AudioContext(); if (audio.state === 'suspended') void audio.resume();
  const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at; o.type = type; o.frequency.value = hz; g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(volume, t + 0.01); g.gain.setValueAtTime(volume, t + seconds - 0.02); g.gain.linearRampToValueAtTime(0, t + seconds);
  o.connect(g).connect(audio.destination); o.start(t); o.stop(t + seconds);
}
export const play = {
  checkIn: () => tone(660, 0, 0.07, 0.04),
  amber: () => { tone(520, 0, 0.16, 0.08); tone(520, 0.24, 0.16, 0.08); },
  red: () => { for (let i = 0; i < 4; i++) tone(i % 2 ? 620 : 880, i * 0.16, 0.14, 0.12, 'square'); },
};
