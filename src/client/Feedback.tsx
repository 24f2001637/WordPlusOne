import { useState } from "react";
import { Music2, Vibrate, Volume2 } from "lucide-react";

let audio: AudioContext | undefined;
export function unlockSound() {
  if (!window.AudioContext || localStorage.sound !== "on") return;
  audio ??= new AudioContext();
  if (audio.state === "suspended") void audio.resume();
}
export function feedback(
  kind:
    | "letter"
    | "win"
    | "score"
    | "error"
    | "turn"
    | "warn"
    | "select"
    | "submit",
  length = 0,
) {
  if (kind !== "select" && localStorage.haptics === "on" && navigator.vibrate)
    navigator.vibrate(kind === "error" ? [25, 35, 25] : 14);
  if (localStorage.sound !== "on" || !audio || audio.state !== "running")
    return;
  const ctx = audio;
  const notes = {
    letter: [523],
    select: [
      [392, 440, 494, 523, 587, 659, 784, 880, 988, 1047][
        Math.min(9, length - 1)
      ],
    ],
    submit: [659, 988],
    turn: [440, 660],
    score: [523, 659, 784],
    error: [220, 146],
    warn: [380],
    win: [523, 659, 784, 1046, 1318],
  }[kind];
  notes.forEach((hz, i) => {
    const t = ctx.currentTime + i * 0.087;
    const voice = ctx.createOscillator(),
      volume = ctx.createGain();
    voice.type = kind === "letter" || kind === "select" ? "triangle" : "sine";
    voice.frequency.value = hz;
    if (kind === "letter")
      voice.frequency.exponentialRampToValueAtTime(hz * 0.65, t + 0.075);
    volume.gain.setValueAtTime(0.0001, t);
    volume.gain.exponentialRampToValueAtTime(
      kind === "select" ? 0.034 : 0.07,
      t + 0.009,
    );
    volume.gain.exponentialRampToValueAtTime(
      0.0001,
      t + (kind === "letter" ? 0.08 : 0.24),
    );
    voice.connect(volume).connect(ctx.destination);
    voice.start(t);
    voice.stop(t + 0.25);
  });
}
export function Preferences() {
  const [sound, setSound] = useState(localStorage.sound === "on");
  const [haptic, setHaptic] = useState(localStorage.haptics === "on");
  return (
    <div className="preferences">
      <label>
        <Music2 /> Sound effects
        <input
          type="checkbox"
          checked={sound}
          onChange={(e) => {
            localStorage.sound = e.target.checked ? "on" : "off";
            setSound(e.target.checked);
            unlockSound();
            feedback("letter");
          }}
        />
      </label>
      <label>
        <Vibrate /> Vibration
        <input
          type="checkbox"
          disabled={!navigator.vibrate}
          checked={haptic && !!navigator.vibrate}
          onChange={(e) => {
            localStorage.haptics = e.target.checked ? "on" : "off";
            setHaptic(e.target.checked);
            if (e.target.checked) navigator.vibrate(20);
          }}
        />
      </label>
      {!navigator.vibrate && (
        <small>Vibration is unavailable on this device.</small>
      )}
    </div>
  );
}
export function Pronounce({ word }: { word: string }) {
  if (!window.speechSynthesis) return null;
  // Avoid sending lexical data to remote speech services.
  const speak = () => {
    const voice = speechSynthesis
      .getVoices()
      .find((v) => v.localService && v.lang.startsWith("en"));
    if (!voice) return;
    const sentence = new SpeechSynthesisUtterance(word.toLowerCase());
    sentence.voice = voice;
    sentence.rate = 0.85;
    speechSynthesis.cancel();
    speechSynthesis.speak(sentence);
  };
  return speechSynthesis
    .getVoices()
    .some((v) => v.localService && v.lang.startsWith("en")) ? (
    <button onClick={speak} aria-label="Pronounce word">
      <Volume2 />
    </button>
  ) : null;
}
export function Celebration({ victory = false }: { victory?: boolean }) {
  return (
    <div
      className={victory ? "confetti victory" : "confetti"}
      aria-hidden="true"
    >
      {Array.from({ length: victory ? 48 : 14 }, (_, i) => (
        <i
          key={i}
          style={{
            left: ((i * 37) % 100) + "%",
            animationDelay: (i % 6) * 0.055 + "s",
            background: ["#ff6011", "#ffd030", "#7127fb", "#ee5cb1", "#36c5ba"][
              i % 5
            ],
            rotate: i * 31 + "deg",
          }}
        />
      ))}
    </div>
  );
}
