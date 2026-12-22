const $ = (q) => document.querySelector(q),
  $$ = (q) => [...document.querySelectorAll(q)];
const processed = new Audio(),
  direct = new Audio();
let player = processed;
const hz = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000],
  modes = ["Спектр", "Волна", "Орбита", "Частицы", "Туннель", "Винил"];
let ac,
  an,
  filters = [],
  panner,
  gain,
  freq,
  wav,
  autogain,
  beat = 0,
  sourceURL = "",
  peakData,
  decodeSeq = 0;
function engine() {
  if (!ac) {
    ac = new AudioContext();
    let node = ac.createMediaElementSource(processed);
    filters = hz.map((f) => {
      let b = ac.createBiquadFilter();
      b.type = "peaking";
      b.frequency.value = Math.min(f, ac.sampleRate * 0.48);
      b.Q.value = 1.28;
      node.connect(b);
      node = b;
      return b;
    });
    gain = ac.createGain();
    panner = ac.createStereoPanner();
    const limiter = ac.createDynamicsCompressor();
    limiter.threshold.value = -3;
    limiter.knee.value = 3;
    limiter.ratio.value = 14;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.15;
    an = ac.createAnalyser();
    an.fftSize = 2048;
    an.smoothingTimeConstant = 0.79;
    freq = new Uint8Array(1024);
    wav = new Uint8Array(2048);
    node
      .connect(gain)
      .connect(panner)
      .connect(limiter)
      .connect(an)
      .connect(ac.destination);
  }
  applySound();
  return ac.resume();
}
function applySound() {
  player.volume = p.vol;
  player.playbackRate = p.speed;
  if (!ac) return;
  filters.forEach((f, i) =>
    f.gain.setTargetAtTime(p.eq[i], ac.currentTime, 0.02),
  );
  panner.pan.setTargetAtTime(p.pan, ac.currentTime, 0.02);
  gain.gain.setTargetAtTime(
    p.normalize && autogain ? autogain : 1,
    ac.currentTime,
    0.1,
  );
}
function selectOutput(output) {
  if (output === player) return;
  player.pause();
  player.removeAttribute("src");
  player.load();
  player = output;
  applySound();
}
function setSource(blob) {
  selectOutput(processed);
  player.pause();
  if (sourceURL) URL.revokeObjectURL(sourceURL);
  const online = typeof blob === "string";
  sourceURL = online ? "" : URL.createObjectURL(blob);
  player.crossOrigin = "anonymous";
  player.src = online ? blob : sourceURL;
  peakData = null;
  autogain = null;
  applySound();
  const seq = ++decodeSeq;
  if (online || blob.size > 42000000 || now.duration > 600) return;
  setTimeout(async () => {
    try {
      if (seq !== decodeSeq || !ac) return;
      const decoded = await ac.decodeAudioData(await blob.arrayBuffer());
      if (seq !== decodeSeq) return;
      if (!now.bpm) {
        const samples = decoded.getChannelData(0),
          step = Math.round(decoded.sampleRate / 100),
          flux = [];
        let last = 0,
          max = 0,
          best = 0;
        for (
          let i = 0;
          i < Math.min(samples.length, step * 9000) - step;
          i += step
        ) {
          let e = 0;
          for (let j = i; j < i + step; j += 5) e += Math.abs(samples[j]);
          flux.push(Math.max(0, e - last));
          last = e;
        }
        for (let d = 33; d <= 90; d++) {
          let score = 0;
          for (let j = d; j < flux.length; j++) score += flux[j] * flux[j - d];
          if (score > max) {
            best = d;
            max = score;
          }
        }
        if (best) {
          now.bpm = Math.round(6000 / best);
          save();
        }
      }
      const channel = decoded.getChannelData(0),
        step = Math.max(1, Math.floor(channel.length / 300)),
        peaks = new Float32Array(300);
      let sum = 0,
        count = 0;
      for (let k = 0; k < 300; k++) {
        let a = 0;
        for (let j = k * step; j < (k + 1) * step; j += 8) {
          let x = channel[j];
          a = Math.max(a, Math.abs(x));
          sum += x * x;
          count++;
        }
        peaks[k] = a;
      }
      peakData = peaks;
      autogain = Math.min(
        2,
        Math.max(0.4, 0.14 / Math.max(0.005, Math.sqrt(sum / count))),
      );
      applySound();
      progress();
    } catch {}
  }, 200);
}
function resize(el) {
  const w = el.clientWidth,
    h = el.clientHeight,
    r = Math.min(devicePixelRatio, 2);
  if (el.width !== Math.round(w * r) || el.height !== Math.round(h * r)) {
    el.width = Math.round(w * r);
    el.height = Math.round(h * r);
  }
  const c = el.getContext("2d");
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, w, h);
  return [c, w, h];
}
function progress() {
  const ratio = player.currentTime / (player.duration || now?.duration || 1);
  $$(".progress").forEach((box) => {
    box.querySelector("input").value = ratio * 1000;
    box.querySelector("time").textContent = clock(player.currentTime);
    const [c, w, h] = resize(box.querySelector("canvas")),
      n = Math.max(1, Math.floor(w / 3)),
      accent = getComputedStyle(document.documentElement).getPropertyValue(
        "--accent",
      );
    for (let j = 0; j < n; j++) {
      let a = peakData
        ? Math.max(3, peakData[Math.floor((j * 300) / n)] * h)
        : 3;
      c.fillStyle = j / n <= ratio ? accent : "#777481";
      c.fillRect(j * 3, (h - a) / 2, peakData ? 2 : 3, a);
    }
  });
}
function ribbon(el, t) {
  const [c, w, h] = resize(el),
    pi = Math.PI;
  const scale = Math.min(w * 0.265, h * 0.91);
  c.save();
  c.translate(w * 0.735, h * 0.5);
  c.scale(scale, scale);
  c.rotate(-0.3);
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 88; i++) {
    const u = i / 88,
      phase = u * pi * 2;
    c.beginPath();
    for (let j = 0; j <= 210; j++) {
      const a = (j / 210) * pi * 2,
        twist = phase + 2 * a + t * 0.5;
      const r = 0.71 + 0.24 * Math.cos(twist) + 0.085 * Math.cos(a * 3 + t);
      let x = r * Math.cos(a) * 1.13 + 0.14 * Math.sin(a * 2 + phase);
      let y =
        r * Math.sin(a) * 0.56 +
        0.22 * Math.sin(twist) +
        0.13 * Math.sin(2 * a + t * 0.7);
      c.lineTo(x, y * (1 + beat * 0.1));
    }
    c.strokeStyle =
      "hsla(" +
      (227 + u * 87) +
      ",100%,68%," +
      (0.19 + 0.26 * Math.pow(Math.sin(phase * 2 + t), 4)) +
      ")";
    c.lineWidth = 1.18 / scale;
    c.stroke();
  }
  c.restore();
}
const vinyl = new Image();
function visual(el, t) {
  const [c, w, h] = resize(el),
    r = Math.min(w, h),
    pi = Math.PI,
    amp = p.sensitivity;
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, "#52dff6");
  g.addColorStop(0.52, p.accentColor || "#ac80ff");
  g.addColorStop(1, "#ff73ab");
  c.fillStyle = c.strokeStyle = g;
  c.lineWidth = 2;
  const level = (i) =>
    Math.min(1, (amp * (freq?.[Math.floor(2 ** (i * 9.85))] || 0)) / 255);
  if (p.mode === 0)
    for (let i = 0; i < 96; i++) {
      let a = 4 + level(i / 96) * h * 0.93;
      c.beginPath();
      c.roundRect((i * w) / 96, (h - a) / 2, w / 140, a, 8);
      c.fill();
    }
  if (p.mode === 1) {
    if (an) an.getByteTimeDomainData(wav);
    c.beginPath();
    for (let i = 0; i < 2048; i++)
      c.lineTo(
        (w * i) / 2047,
        h * (0.5 + (((wav?.[i] ?? 128) - 128) * amp) / 256),
      );
    c.stroke();
  }
  c.translate(w / 2, h / 2);
  if (p.mode === 2)
    for (let i = 0; i < 144; i++) {
      c.rotate(pi / 72);
      c.fillRect(-1.6, r * 0.2, 3, r * (0.02 + 0.26 * level(i / 144)));
    }
  if (p.mode === 3)
    for (let i = 0; i < 750; i++) {
      const s = (i * 0.618 + t * 0.064) % 1,
        a = i * 17 + t * 0.09,
        d = s * (0.38 + level((i % 93) / 94) * 0.2);
      c.globalAlpha = 1 - s * 0.8;
      c.beginPath();
      c.arc(
        w * d * Math.cos(a),
        h * d * Math.sin(a),
        s * 3 + beat * 2,
        0,
        2 * pi,
      );
      c.fill();
    }
  if (p.mode === 4)
    for (let i = 0; i < 36; i++) {
      const s = (t * 0.24 + i / 36) % 1;
      c.globalAlpha = 1 - s;
      c.beginPath();
      for (let j = 0; j <= 72; j++) {
        let a = (j * pi) / 36 + t * 0.35 + s * 2,
          d =
            (r * 0.08 + s * s * Math.max(w, h) * 0.8) *
            (1 + 0.18 * level((j % 72) / 72));
        c.lineTo(d * Math.cos(a), d * Math.sin(a));
      }
      c.closePath();
      c.stroke();
    }
  if (p.mode === 5) {
    c.rotate(t * 1.6);
    c.fillStyle = "#101016";
    c.beginPath();
    c.arc(0, 0, r * 0.48, 0, pi * 2);
    c.fill();
    for (let i = 0; i < 42; i++) {
      c.globalAlpha = 0.12 + 0.1 * Math.sin(i);
      c.beginPath();
      c.arc(0, 0, r * (0.24 + i * 0.0057), 0, pi * 2);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.beginPath();
    c.arc(0, 0, r * 0.23, 0, pi * 2);
    c.clip();
    if (vinyl.complete && vinyl.naturalWidth)
      c.drawImage(vinyl, -r * 0.23, -r * 0.23, r * 0.46, r * 0.46);
  }
}
let lastFrame = 0,
  timeMotion = 0,
  dirty = true;
function frame(ms) {
  requestAnimationFrame(frame);
  if (ms - lastFrame < 40 || document.hidden || (player.paused && !dirty))
    return;
  if (!player.paused) timeMotion += Math.min(0.1, (ms - lastFrame) / 1000);
  lastFrame = ms;
  dirty = false;
  if (an) {
    an.getByteFrequencyData(freq);
    beat = (freq[3] + freq[5]) / 510;
  }
  const el = $("#ribbon"),
    v = $("#screen");
  if (v) visual(v, timeMotion);
  else if (
    el &&
    !$("#modal").open &&
    el.getBoundingClientRect().bottom > 0 &&
    (!matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !el.dataset.drawn)
  ) {
    ribbon(el, timeMotion * 0.6);
    el.dataset.drawn = 1;
  }
}
requestAnimationFrame(frame);
window.addEventListener("resize", () => {
  dirty = true;
  progress();
});
