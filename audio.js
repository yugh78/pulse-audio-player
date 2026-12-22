const $ = (s) => document.querySelector(s),
  player = new Audio();
let context,
  analyser,
  data,
  mode = 0;
player.volume = 0.65;
const filters = [];
function connect() {
  if (!context) {
    context = new AudioContext();
    let node = context.createMediaElementSource(player);
    for (const hz of [80, 250, 1000, 4000, 12000]) {
      const f = context.createBiquadFilter();
      f.type = "peaking";
      f.frequency.value = hz;
      f.Q.value = 1;
      node.connect(f);
      node = f;
      filters.push(f);
      const label = document.createElement("label");
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = -9;
      slider.max = 9;
      slider.value = 0;
      const title = document.createTextNode(hz + " Гц · 0 дБ");
      slider.oninput = () => {
        f.gain.setTargetAtTime(+slider.value, context.currentTime, 0.015);
        title.data = hz + " Гц · " + slider.value + " дБ";
      };
      label.append(title, slider);
      $("#bands").append(label);
    }
    analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    analyser.smoothingTimeConstant = 0.78;
    data = new Uint8Array(analyser.fftSize);
    node.connect(analyser);
    analyser.connect(context.destination);
    requestAnimationFrame(draw);
  }
  return context.resume();
}
const canvas = $("canvas"),
  ctx = canvas.getContext("2d");
function draw() {
  requestAnimationFrame(draw);
  if (player.paused) return;
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (canvas.width !== 2 * w || canvas.height !== 2 * h) {
    canvas.width = 2 * w;
    canvas.height = 2 * h;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
  }
  ctx.clearRect(0, 0, w, h);
  const gradient = ctx.createLinearGradient(0, 0, w, 0);
  ["#7adffe", "#aa87ff", "#f08be8"].forEach((c, i) =>
    gradient.addColorStop(i / 2, c),
  );
  ctx.fillStyle = ctx.strokeStyle = gradient;
  ctx.lineWidth = 2;
  if (mode === 1) {
    analyser.getByteTimeDomainData(data);
    ctx.beginPath();
    for (let i = 0; i < data.length; i++)
      ctx.lineTo((i * w) / (data.length - 1), (data[i] * h) / 256);
    ctx.stroke();
    return;
  }
  analyser.getByteFrequencyData(data);
  const count = 96;
  for (let i = 0; i < count; i++) {
    const bin = Math.floor(2 ** ((i * 10) / count));
    const limit = Math.max(bin + 1, Math.floor(2 ** (((i + 1) * 10) / count)));
    let peak = 0;
    for (let j = bin; j < limit; j++) peak = Math.max(peak, data[j]);
    const a = peak / 255;
    if (mode === 0) {
      const size = 3 + a * h * 0.94;
      ctx.beginPath();
      ctx.roundRect(
        (i * w) / count,
        (h - size) / 2,
        (w / count) * 0.64,
        size,
        4,
      );
      ctx.fill();
    } else {
      ctx.save();
      ctx.translate(w / 2, h / 2);
      ctx.rotate((i * 2 * Math.PI) / count);
      const r = Math.min(w, h);
      ctx.fillRect(-1.5, r * 0.18, 3, r * (0.05 + 0.25 * a));
      ctx.restore();
    }
  }
}
function selectMode(i) {
  mode = i;
  [...$(".modes").children].forEach((b, j) =>
    b.classList.toggle("on", j === i),
  );
}
[...$(".modes").children]
  .slice(0, 3)
  .forEach((b, i) => (b.onclick = () => selectMode(i)));
selectMode(0);
$("#equal").onclick = () => {
  connect();
  $("#bands").hidden = !$("#bands").hidden;
};
$("#full").onclick = async () => {
  const s = $("#stage");
  if (document.fullscreenElement) return document.exitFullscreen();
  try {
    await s.requestFullscreen();
  } catch {
    s.classList.toggle("big");
  }
};
