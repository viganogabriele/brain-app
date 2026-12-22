/** Three soft rising notes; says a timer has run out. */
export function chime() {
  try {
    const context = new window.AudioContext();

    for (const [index, frequency] of [660, 880, 1320].entries()) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = context.currentTime + index * 0.18;
      oscillator.frequency.value = frequency;
      oscillator.type = "sine";
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.6);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.7);
    }
  } catch {
    // Audio can be blocked; the message still tells.
  }
}
