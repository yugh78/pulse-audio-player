const all = "Все треки",
  stars = "Избранное";
let tracks = ["Neon Drift", "Afterglow", "Low Orbit"].map((title, i) => ({
  title,
  artist: "Pulse Studio",
  id: "demo" + i,
  file: demo(i),
  duration: 48 + i * 8,
}));
let lists = new Map(),
  active = all,
  current,
  db,
  url,
  timer,
  random = false,
  repeat = 0;
const clock = (s) =>
  Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
function message(s) {
  const box = $("output");
  box.hidden = false;
  box.textContent = s;
  clearTimeout(timer);
  timer = setTimeout(() => (box.hidden = true), 3500);
}
function store() {
  if (!db) return;
  const tx = db.transaction("state", "readwrite");
  tx.onabort = () =>
    message("Не удалось сохранить. Проверьте свободное место.");
  tx.objectStore("state").put({ tracks, lists }, 1);
}
function group() {
  if (active === all) return tracks;
  if (active === stars) return tracks.filter((t) => t.star);
  return lists
    .get(active)
    .map((id) => tracks.find((t) => t.id === id))
    .filter(Boolean);
}
function button(text, action, hint = text) {
  const b = document.createElement("button");
  b.textContent = text;
  b.onclick = action;
  b.title = hint;
  return b;
}
function art(t) {
  if (t.cover) return 'url("' + t.cover + '")';
  const hue = (260 + tracks.indexOf(t) * 63) % 360;
  return (
    "repeating-radial-gradient(ellipse at 70% 80%,transparent 0 4%,#ffffff44 5%,transparent 6%),linear-gradient(135deg,hsl(" +
    hue +
    ",90%,74%),#261545 55%,hsl(" +
    ((hue + 60) % 360) +
    ",95%,68%))"
  );
}
function switchList(name) {
  active = name;
  $("#search").value = "";
  render();
}
function render() {
  const nav = $("#lists");
  nav.replaceChildren();
  for (const name of [all, stars, ...lists.keys()]) {
    const b = button(name, () => switchList(name));
    if (name === active) b.className = "on";
    nav.append(b);
  }
  $("#title").textContent = current?.title || "Добавьте музыку";
  $("#artist").textContent = current?.artist || "";
  $("#cover").style.backgroundImage = current ? art(current) : "none";
  $("#like").textContent = current?.star ? "♥" : "♡";
  $("#heading").textContent = active;
  const q = $("#search").value.trim().toLowerCase();
  const shown = group().filter((t) =>
    (t.title + " " + t.artist).toLowerCase().includes(q),
  );
  $("#total").textContent =
    shown.length +
    " тр.  /  " +
    clock(shown.reduce((a, t) => a + t.duration, 0));
  const rows = $("#rows");
  rows.replaceChildren();
  for (const t of shown) {
    const row = document.createElement("div"),
      pic = document.createElement("div");
    pic.className = "mini";
    pic.style.backgroundImage = art(t);
    row.className = "row" + (t === current ? " on" : "");
    const name = button(t.title, () => load(t, true)),
      artist = document.createElement("span");
    artist.textContent = t.artist;
    name.className = "name";
    name.append(artist);
    row.append(
      pic,
      name,
      clock(t.duration),
      button(t.star ? "♥" : "♡", () => favorite(t), "В избранное"),
      button("＋", () => assign(t), "В плейлист"),
      button("×", () => remove(t), "Убрать из списка"),
    );
    rows.append(row);
  }
}
function favorite(t) {
  if (t) {
    t.star = !t.star;
    store();
    render();
  }
}
function assign(t) {
  const name = prompt(
    "Название плейлиста (можно создать новый)\n" + [...lists.keys()].join(", "),
  )?.trim();
  if (!name || [all, stars].includes(name)) return;
  if (!lists.has(name)) lists.set(name, []);
  const ids = lists.get(name);
  if (t && !ids.includes(t.id)) ids.push(t.id);
  store();
  switchList(name);
}
function remove(t) {
  if (active === stars) return favorite(t);
  if (active === all) {
    if (!confirm("Убрать из медиатеки и всех списков?")) return;
    tracks = tracks.filter((x) => x !== t);
    for (const [k, v] of lists)
      lists.set(
        k,
        v.filter((id) => id !== t.id),
      );
    if (current === t) load(tracks[0]);
  } else
    lists.set(
      active,
      lists.get(active).filter((id) => id !== t.id),
    );
  store();
  render();
}
function load(t, start = false) {
  player.pause();
  current = t;
  if (url) URL.revokeObjectURL(url);
  player.removeAttribute("src");
  player.load();
  if (t) player.src = url = URL.createObjectURL(t.file);
  $("#end").textContent = clock(t?.duration || 0);
  $("#now").textContent = "0:00";
  $("#seek").value = 0;
  render();
  if (start && t) play();
}
async function play() {
  if (!current) return message("Сначала выберите трек");
  try {
    await connect();
    await player.play();
  } catch (e) {
    if (e.name !== "AbortError") message("Браузер не смог открыть запись");
  }
}
function step(d, auto = false) {
  const a = group(),
    i = a.indexOf(current);
  if (!a.length) return message("Список пуст");
  if (auto && repeat === 1) return load(current, true);
  if (auto && !random && !repeat && i === a.length - 1) return;
  let j = i < 0 ? 0 : (i + d + a.length) % a.length;
  if (random && a.length > 1 && i >= 0)
    j = (i + 1 + Math.floor(Math.random() * (a.length - 1))) % a.length;
  load(a[j], true);
}
player.onended = () => step(1, true);
player.onplay = () => ($("#play").textContent = "Ⅱ");
player.onpause = () => ($("#play").textContent = "▶");
player.ontimeupdate = () => {
  $("#now").textContent = clock(player.currentTime);
  $("#seek").value = (1000 * player.currentTime) / (player.duration || 1);
};
$("#play").onclick = () => (player.paused ? play() : player.pause());
$("#prev").onclick = () => step(-1);
$("#next").onclick = () => step(1);
$("#seek").oninput = (e) => {
  if (isFinite(player.duration))
    player.currentTime = (e.target.value * player.duration) / 1000;
};
$("#volume").oninput = (e) => (player.volume = e.target.value / 100);
$("#shuffle").onclick = (e) =>
  e.target.classList.toggle("on", (random = !random));
$("#repeat").onclick = (e) => {
  repeat = (repeat + 1) % 3;
  e.target.textContent = ["↻", "↻ 1", "↻ Все"][repeat];
  e.target.classList.toggle("on", !!repeat);
};
$("#search").oninput = render;
$("#like").onclick = () => favorite(current);
$("#create").onclick = () => assign();
document.onkeydown = (e) => {
  if (e.target.matches("input") || e.ctrlKey || e.altKey) return;
  if (e.code === "Space" && !e.target.matches("button")) {
    e.preventDefault();
    $("#play").click();
  }
  if (e.key === "ArrowRight") step(1);
  if (e.key === "ArrowLeft") step(-1);
};
// Чтение встроенной обложки APIC для ID3v2.3/2.4.
async function cover(file) {
  const b = new Uint8Array(await file.slice(0, 2097152).arrayBuffer());
  if (b[0] !== 73 || b[1] !== 68 || b[2] !== 51 || ![3, 4].includes(b[3]))
    return;
  for (let i = 10; i + 10 < b.length;) {
    const size = b
      .slice(i + 4, i + 8)
      .reduce((a, v) => a * (b[3] === 4 ? 128 : 256) + v, 0);
    if (!size || i + 10 + size > b.length) return;
    if (String.fromCharCode(...b.slice(i, i + 4)) === "APIC") {
      const end = i + 10 + size;
      for (let j = i + 10; j < end; j++) {
        const jpg = b[j] === 255 && b[j + 1] === 216,
          png = b[j] === 137 && b[j + 1] === 80;
        if (jpg || png)
          return new Promise((resolve) => {
            const r = new FileReader();
            r.onloadend = () => resolve(r.result);
            r.readAsDataURL(
              new Blob([b.slice(j, end)], {
                type: jpg ? "image/jpeg" : "image/png",
              }),
            );
          });
      }
    }
    i += 10 + size;
  }
}
async function ingest(files) {
  let count = 0;
  for (const file of Array.from(files)) {
    const id = file.name + "|" + file.size + "|" + file.lastModified;
    if (
      tracks.some((t) => t.id === id) ||
      !/\.(mp3|wav|flac|ogg|m4a)$/i.test(file.name)
    )
      continue;
    const tmp = URL.createObjectURL(file),
      probe = new Audio();
    const duration = await new Promise((resolve) => {
      const timeout = setTimeout(() => resolve(0), 10000);
      probe.onloadedmetadata = () => {
        clearTimeout(timeout);
        resolve(probe.duration);
      };
      probe.onerror = () => {
        clearTimeout(timeout);
        resolve(0);
      };
      probe.src = tmp;
    });
    URL.revokeObjectURL(tmp);
    if (!duration || !isFinite(duration)) continue;
    const parts = file.name.replace(/\.[^.]+$/, "").split(" - ");
    const artist = parts.length > 1 ? parts.shift() : "Локальная запись";
    tracks.push({
      id,
      file,
      duration,
      artist,
      title: parts.join(" - "),
      cover: await cover(file),
    });
    count++;
  }
  if (!current) load(tracks[0]);
  store();
  switchList(all);
  message("Добавлено: " + count + " · Пропущено: " + (files.length - count));
}
for (const [id, picker] of [
  ["add", "files"],
  ["folder", "dir"],
]) {
  $("#" + id).onclick = () => $("#" + picker).click();
  $("#" + picker).onchange = (e) => {
    ingest(e.target.files);
    e.target.value = "";
  };
}
document.ondragover = (e) => e.preventDefault();
document.ondrop = (e) => {
  e.preventDefault();
  ingest(e.dataTransfer.files);
};
$("#save").onclick = () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify({ name: active, ids: group().map((t) => t.id) })]),
  );
  a.download = "pulse.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
};
$("#open").onclick = () => $("#json").click();
$("#json").onchange = async (e) => {
  try {
    const { name, ids } = JSON.parse(await e.target.files[0].text());
    if (typeof name !== "string" || !Array.isArray(ids)) throw Error();
    let key = name + " (импорт)";
    while (lists.has(key)) key += "+";
    const found = [
      ...new Set(ids.filter((id) => tracks.some((t) => t.id === id))),
    ];
    lists.set(key, found);
    store();
    switchList(key);
    message("Найдено треков: " + found.length + " из " + ids.length);
  } catch {
    message("Не удалось прочитать список");
  }
  e.target.value = "";
};
function init() {
  const req = indexedDB.open("pulse", 1);
  req.onupgradeneeded = () => req.result.createObjectStore("state");
  req.onerror = () => load(tracks[0]);
  req.onsuccess = () => {
    db = req.result;
    const read = db.transaction("state").objectStore("state").get(1);
    read.onsuccess = () => {
      if (read.result) ({ tracks, lists } = read.result);
      $("#storage").textContent = "●  Хранение в браузере";
      load(tracks[0]);
    };
    read.onerror = () => load(tracks[0]);
  };
}
try {
  init();
} catch {
  load(tracks[0]);
}
