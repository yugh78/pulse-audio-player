// Три монофонических этюда. Заголовок RIFF PCM, 16 бит.
function demo(n) {
  const rate = 22050,
    length = rate * (48 + n * 8);
  const bytes = new ArrayBuffer(44 + length * 2),
    view = new DataView(bytes);
  const tag = (i, s) =>
    [...s].forEach((c, j) => view.setUint8(i + j, c.charCodeAt(0)));
  tag(0, "RIFF");
  tag(8, "WAVEfmt ");
  tag(36, "data");
  for (const [i, x] of [
    [4, length * 2 + 36],
    [16, 16],
    [24, rate],
    [28, rate * 2],
    [40, length * 2],
  ])
    view.setUint32(i, x, true);
  for (const [i, x] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    view.setUint16(i, x, true);
  const notes = [0, 7, 12, 15, 19, 12, 7, 10],
    base = [110, 130.81, 98][n];
  for (let i = 0; i < length; i++) {
    const t = i / rate,
      beat = t * (4 + n * 0.5),
      k = Math.floor(beat),
      u = beat - k;
    const root = base * 2 ** ([0, -4, -2, -5][Math.floor(k / 8) % 4] / 12);
    const phase = 2 * Math.PI * root * t,
      freq = 2 ** (notes[(k * (1 + 2 * n)) % 8] / 12);
    const chord = Math.sin(phase / 2) * 0.34 + Math.sin(phase * 1.5) * 0.12;
    const pluck =
      (Math.sin(phase * freq * 2) + 0.18 * Math.sin(phase * freq * 4)) *
      Math.exp(-3 * u);
    const kick = Math.sin(42 * Math.sqrt(u + 0.01)) * Math.exp(-6 * u);
    const v = chord + 0.38 * pluck + (k % 2 ? 0 : 0.45 * kick);
    view.setInt16(
      44 + 2 * i,
      22000 * v * Math.min(1, u * 22, (1 - u) * 30),
      true,
    );
  }
  return new Blob([bytes], { type: "audio/wav" });
}
