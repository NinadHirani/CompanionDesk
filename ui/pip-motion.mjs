// Each gesture is finite. The scene sleeps between blinks and interactions.
export function gesture(blinkAge, waveAge) {
  const blink = Math.max(0, 1 - Math.abs(blinkAge - 84) / 84);
  const t = Math.min(1, Math.max(0, waveAge / 1370));
  const lift = Math.sin(Math.PI / 2 * Math.min(1, t * 5, (1 - t) * 4));
  return {
    eyes: 1 - .92 * blink,
    arm: lift * (1.55 + .31 * Math.sin(t * 5 * Math.PI)),
    tilt: lift * Math.sin(t * Math.PI) * .16,
    hop: lift * (.046 + .042 * Math.sin(t * Math.PI * 4)),
    active: blinkAge < 168 || waveAge < 1370
  };
}
