// Built-in, locally synthesized instrumentals
const catalog = [
  ["Neon Drift", "Pulse Studio", "Nightfall", "Synthwave", 110, 0],
  ["Afterglow", "Solara", "Golden Hour", "Chillout", 90, 1],
  ["Low Orbit", "Pulse Studio", "Nightfall", "Ambient", 72, 2],
  ["Tidal Motion", "Northline", "Horizons", "House", 124, 3],
  ["Velvet Skies", "Solara", "Golden Hour", "Chillout", 84, 4],
  ["Ascend", "Northline", "Horizons", "House", 130, 5],
].map(([title, artist, album, genre, bpm, n]) => ({
  id: "demo" + n,
  title,
  artist,
  album,
  genre,
  bpm,
  n,
  duration: 48 + n * 8,
  added: 6 - n,
}));
function synth(t) {
  const rate = 22050,
    N = rate * t.duration,
    raw = new ArrayBuffer(44 + 2 * N),
    dv = new DataView(raw);
  function tag(i, s) {
    for (let j = 0; j < s.length; j++) dv.setUint8(i + j, s.charCodeAt(j));
  }
  tag(0, "RIFF");
  tag(8, "WAVEfmt ");
  tag(36, "data");
  for (let [i, v] of [
    [4, N * 2 + 36],
    [16, 16],
    [24, rate],
    [28, rate * 2],
    [40, N * 2],
  ])
    dv.setUint32(i, v, true);
  for (let [i, v] of [
    [20, 1],
    [22, 1],
    [32, 2],
    [34, 16],
  ])
    dv.setUint16(i, v, true);
  const { sin, PI, exp, min } = Math,
    tau = 2 * PI,
    n = t.n,
    base = [110, 130.81, 98, 123.47, 146.83, 103.83][n];
  const step = 30 / t.bpm,
    roots = [
      [0, -4, 3, -2],
      [0, 5, -2, 3],
      [0, -5, 3, -2],
    ][n % 3];
  let notes = [];
  for (let j = 0; j < t.duration / step; j++) {
    const root = roots[(j >> 3) % 4],
      minor = root === 0 || root === 5 || root === -5;
    const chord = [0, minor ? 3 : 4, 7, 12, minor ? 15 : 16, 19, 24];
    const f = base * 2 ** (root / 12) * tau;
    notes.push([
      f,
      f * 2 ** (chord[1] / 12),
      f *
        2 **
          (chord[
            [0, 3, 4, 2, 5, 4, 3, 2, 3, 1, 2, 3, 6, 5, 3, 2][(j + n * 3) % 16]
          ] /
            12),
    ]);
  }
  let seed = 5;
  for (let i = 0; i < N; i++) {
    const sec = i / rate,
      k = Math.floor(sec / step),
      u = sec - k * step,
      v = sec - (k - (k % 2)) * step,
      w = sec - (k - (k % 8)) * step;
    const [f, g, m] = notes[k],
      pad =
        (sin(f * sec) +
          sin(g * sec) +
          sin(f * 1.498 * sec) +
          sin(f * 2.003 * sec)) *
        0.085 *
        min(1, w * 6, (8 * step - w) * 6);
    const bell =
      (sin(m * 2 * u) + 0.25 * sin(m * 4 * u)) *
      min(1, u * 180, (step - u) * 38) *
      exp(-u * 9) *
      0.22;
    const bass = sin((f * v) / 2) * 0.23 * min(1, v * 37, (2 * step - v) * 20);
    const kick = sin(310 * v + 39 * (1 - exp(-40 * v))) * exp(-13 * v) * 0.46;
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    const hiss =
      (seed / 4294967296 - 0.5) *
      exp(-u * (k % 4 === 2 ? 24 : 78)) *
      (k % 4 === 2 ? 0.22 : 0.1);
    const a =
      pad +
      bell +
      bass +
      (n === 2 ? 0.05 : sec < step * 8 ? 0.16 : 1) * (kick + hiss);
    dv.setInt16(
      44 + 2 * i,
      Math.tanh(a * 1.3) * 28500 * min(1, sec * 3, (t.duration - sec) / 2),
      true,
    );
  }
  return new Blob([raw], { type: "audio/wav" });
}
const posters = new Map();
function poster(n) {
  if (posters.has(n)) return posters.get(n);
  let el = document.createElement("canvas"),
    s = 500;
  el.width = el.height = s;
  let c = el.getContext("2d"),
    seed = n * 99 + 4,
    rand = () =>
      (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const palettes = [
    ["#100941", "#9847dc", "#fea1cf"],
    ["#601644", "#ec5844", "#ffcb72"],
    ["#07142b", "#2467a8", "#8bf9f9"],
    ["#021d27", "#008782", "#ccf187"],
    ["#2d114b", "#da4a89", "#ffb9ab"],
    ["#170626", "#633ad6", "#6ed2ff"],
  ];
  const [deep, mid, light] = palettes[n % 6],
    gradient = c.createLinearGradient(0, 0, 0, s);
  gradient.addColorStop(0, deep);
  gradient.addColorStop(0.48, mid);
  gradient.addColorStop(0.7, light);
  gradient.addColorStop(1, deep);
  c.fillStyle = gradient;
  c.fillRect(0, 0, s, s);
  for (let i = 0; i < 330; i++) {
    c.fillStyle = "rgba(255,255,255," + rand() * 0.65 + ")";
    c.fillRect(rand() * 500, rand() * 300, rand() * 2.2, 2);
  }
  const X = [305, 240, 165, 280, 300, 215][n % 6],
    Y = 195,
    R = [112, 156, 98, 131, 75, 92][n % 6];
  c.save();
  c.translate(X, Y);
  c.rotate(n % 2 ? -0.2 : 0.35);
  function ring(a, b) {
    c.beginPath();
    c.ellipse(0, 0, 217, 28, 0, a, b);
    c.strokeStyle = light;
    c.lineWidth = 3;
    c.stroke();
  }
  if (n % 3 === 2) ring(Math.PI, 2 * Math.PI);
  c.shadowBlur = 44;
  c.shadowColor = light;
  const sun = c.createLinearGradient(0, -R, 0, R);
  sun.addColorStop(0, "#fffada");
  sun.addColorStop(0.52, light);
  sun.addColorStop(1, mid);
  c.fillStyle = sun;
  c.beginPath();
  c.arc(0, 0, R, 0, 2 * Math.PI);
  c.fill();
  c.shadowBlur = 0;
  if (n % 3 === 2) {
    c.fillStyle = deep;
    c.beginPath();
    c.arc(-6, -5, R - 4, 0, 2 * Math.PI);
    c.fill();
    ring(0, Math.PI);
  }
  c.restore();
  for (let j = 0; j < 7; j++) {
    c.beginPath();
    c.moveTo(0, 500);
    let noise = 0,
      phase = rand() * 6;
    for (let x = 0; x <= 500; x++) {
      noise = noise * 0.97 + (rand() - 0.5) * (n % 2 ? 1 : 6);
      c.lineTo(
        x,
        245 +
          j * 35 +
          Math.sin(x * 0.012 + phase) * 40 +
          Math.cos(x * 0.023 + phase) * 13 +
          noise -
          (n % 2 ? 0 : Math.abs(250 - x) * 0.24),
      );
    }
    c.lineTo(500, 500);
    c.closePath();
    c.fillStyle = j === 6 ? "#0c0b22" : deep;
    c.globalAlpha = 0.25 + j * 0.12;
    c.fill();
    c.globalAlpha = 1;
  }
  if (n === 0 || n === 4) {
    c.fillStyle = "#ffcbeb";
    for (let j = 0; j < 150; j++) {
      let w = 2 + j * j * 0.002;
      c.fillRect(237 + Math.sin(j * 0.037) * j * 0.38 - w, 350 + j, w * 2, 1);
    }
  }
  const img = c.getImageData(0, 0, s, s);
  for (let i = 0; i < img.data.length; i += 4) {
    let z = (rand() - 0.5) * 19;
    for (let j = 0; j < 3; j++) img.data[i + j] += z;
  }
  c.putImageData(img, 0, 0);
  const url = el.toDataURL("image/jpeg", 0.9);
  posters.set(n, url);
  return url;
}
