"use strict";
const modal = $("#modal"),
  view = $("#view"),
  esc = (s) =>
    String(s ?? "").replace(
      /[<>"'&]/g,
      (x) =>
        ({
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
          "&": "&amp;",
        })[x],
    );
const clock = (s) =>
  Math.floor((s || 0) / 60) +
  ":" +
  String(Math.floor((s || 0) % 60)).padStart(2, "0");
const lengthText = (s) =>
  s >= 3600
    ? Math.floor(s / 3600) + " ч " + Math.floor((s % 3600) / 60) + " мин"
    : s >= 60
      ? Math.floor(s / 60) + " мин"
      : Math.round(s) + " с";
const id = () => crypto.randomUUID?.() || Date.now() + "-" + Math.random();
const defaults = (name) => ({
  uid: id(),
  name,
  likes: [],
  banned: [],
  lists: [],
  history: [],
  stats: {},
  days: {},
  vol: 0.65,
  eq: hz.map(() => 0),
  pan: 0,
  speed: 1,
  mode: 0,
  normalize: false,
  sensitivity: 1,
  dynamic: true,
  flow: "Баланс",
  genres: [],
  repeat: 0,
  shuffle: false,
});
let p = defaults("Слушатель"),
  people = [p],
  tracks = catalog.slice(),
  db,
  now = tracks[0],
  queue = tracks.slice(),
  pos = 0,
  flow = false,
  seq = 0,
  listen = 0,
  logged = false,
  prevTime = 0,
  route = "home",
  param = "",
  sort = "new",
  scope = "tracks",
  shown = [],
  selected,
  notifyTimer,
  sleepAt = 0,
  sleepTimer,
  installPrompt,
  saving = false,
  importing = false,
  tagPicture,
  loaded = false;
const find = (k) =>
    savedTrack(k) ||
    netSearch.session.get(k) ||
    queue.find((t) => t.id === k) ||
    p.streamHistory?.[k],
  list = (k) => p.lists.find((l) => l.id === k),
  resolve = (ids) => ids.map(find).filter(Boolean);
const like = (t) => p.likes.includes(t.id);
const stats = (t) =>
  p.stats[t.id] || { seconds: 0, plays: 0, skips: 0, finished: 0 };
const pic = (t) =>
  t.cover ||
  poster(
    t.n ?? Math.abs([...t.title].reduce((a, c) => a + c.charCodeAt(0), 0)) % 6,
  );
const img = (t, cls = "") =>
  '<img loading="lazy" alt="" class="' + cls + '" src="' + esc(pic(t)) + '">';
const attr = (cmd, k = "") => ' data-do="' + cmd + '" data-k="' + esc(k) + '"';
const btn = (
  cmd,
  ico,
  title,
  k = "",
  cls = "",
  label = "",
  size = 21,
  fill = false,
) =>
  '<button type="button" class="' +
  cls +
  '" ' +
  attr(cmd, k) +
  ' title="' +
  esc(title) +
  '" aria-label="' +
  esc(title) +
  '">' +
  (ico ? icon(ico, size, fill) : "") +
  (label ? '<span class="cut">' + esc(label) + "</span>" : "") +
  "</button>";
const action = (cmd, ico, title, k = "", cls = "sub") =>
  btn(cmd, ico, title, k, cls, title, 19);
const item = (cmd, ico, title, k = "", cls = "") =>
  action(cmd, ico, title, k, "item " + cls);
const tabs = (cmd, choices, active) =>
  '<div class="tabs">' +
  choices
    .map(([k, v]) => action(cmd, null, v, k, k === active ? "active" : ""))
    .join("") +
  "</div>";
const meta = (a, b) =>
  '<div class="meta"><b>' + esc(a) + "</b><span>" + esc(b) + "</span></div>";
const part = (s, to = "", k = "") =>
  '<div class="between section"><h2>' +
  esc(s) +
  "</h2>" +
  (to ? action(to, "ChevronRight", "Все", k, "") : "") +
  "</div>";
const av = (x) =>
  x.avatar
    ? '<img alt="" src="' + esc(x.avatar) + '">'
    : esc(x.name.slice(0, 1).toUpperCase());
function toast(s, delay = 3300) {
  const box = $("#toast");
  (modal.open ? modal : document.body).append(box);
  box.textContent = s;
  box.hidden = false;
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => (box.hidden = true), delay);
}
function close() {
  if (document.fullscreenElement && modal.classList.contains("visual"))
    document.exitFullscreen().catch(() => {});
  document.body.append($("#toast"));
  $("#toast").hidden = true;
  modal.close();
  modal.innerHTML = "";
  dirty = true;
}
function show(title, html, cls = "") {
  close();
  modal.className = cls;
  modal.innerHTML =
    '<div class="between top"><h2>' +
    esc(title) +
    "</h2>" +
    btn("close", "X", "Закрыть") +
    "</div>" +
    html;
  modal.showModal();
  modal.scrollTop = 0;
  dirty = true;
}
modal.oncancel = (e) => {
  e.preventDefault();
  close();
};
modal.onclick = (e) => {
  if (e.target === modal && e.clientX < modal.getBoundingClientRect().left)
    close();
};
function getDB(name, version) {
  return new Promise((ok, no) => {
    const req = version ? indexedDB.open(name, version) : indexedDB.open(name);
    req.onupgradeneeded = () => {
      if (version)
        for (let k of ["files", "data"]) req.result.createObjectStore(k);
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => no(req.error);
  });
}
function read(k, key, base = db) {
  return new Promise((ok, no) => {
    const a = base.transaction(k).objectStore(k).get(key);
    a.onsuccess = () => ok(a.result);
    a.onerror = () => no(a.error);
  });
}
const memoryFiles = new Map();
function commit(files = [], remove = []) {
  if (!db) {
    files.forEach(([k, f]) => memoryFiles.set(k, f));
    return Promise.resolve();
  }
  return new Promise((ok, no) => {
    const tx = db.transaction(["data", "files"], "readwrite");
    tx.oncomplete = ok;
    tx.onabort = () => no(tx.error);
    for (const [k, f] of files) tx.objectStore("files").put(f, k);
    remove.forEach((k) => tx.objectStore("files").delete(k));
    tx.objectStore("data").put({ tracks, people, uid: p.uid }, 1);
  });
}
function rememberQueue() {
  if (!ready) return;
  p.order = queue.map((t) => t.id);
  p.pending = queue.filter((t) => t.online && !savedTrack(t.id));
  p.cursor = pos;
}
function restoreQueue() {
  for (const t of p.pending || []) netSearch.session.set(t.id, t);
  queue = [];
  queue = resolve(p.order || []);
  if (!queue.length) queue = tracks.slice();
  now = find(p.last) || queue[0] || tracks[0];
  pos = queue[p.cursor] === now ? p.cursor : Math.max(0, queue.indexOf(now));
}
function save() {
  rememberQueue();
  if (!ready) return Promise.resolve();
  return commit().catch(() =>
    toast("Не удалось сохранить изменения. Проверьте свободное место."),
  );
}
let ready = false;
async function boot() {
  try {
    db = await getDB("pulse-library-v2", 1);
    const data = await read("data", 1);
    if (data) {
      tracks = data.tracks;
      people = data.people;
      let activeUid = data.uid;
      try {
        activeUid = localStorage.getItem("pulse.activeUid") || activeUid;
      } catch {}
      p = people.find((x) => x.uid === activeUid) || people[0];
    } else if (
      !indexedDB.databases ||
      (await indexedDB.databases()).some((x) => x.name === "pulse")
    ) {
      const old = await getDB("pulse");
      if (old.objectStoreNames.contains("state")) {
        const src = await read("state", 1, old);
        if (src) {
          let files = [];
          for (let t of src.tracks) {
            if (t.star) p.likes.push(t.id);
            if (!catalog.some((d) => d.id === t.id)) {
              const { file, ...info } = t;
              tracks.push({ ...info, added: Date.now(), album: "", genre: "" });
              files.push([t.id, file]);
            }
          }
          p.lists = Array.from(src.lists, ([name, ids]) => ({
            name,
            ids,
            id: id(),
            desc: "",
          }));
          await commit(files);
          toast("Медиатека и подборки перенесены из PULSE 1");
        }
      }
      old.close();
    }
  } catch (e) {
    if (!db)
      toast(
        "Хранилище недоступно. Данные останутся до закрытия страницы.",
        7000,
      );
    else toast("Не удалось восстановить всё состояние. Старая база сохранена.");
  }
  if (document.querySelector("meta[name=pulse-server]")) {
    api("library")
      .then((data) => {
        settings.user = data.name;
        data.tracks.map(serverTrack).forEach(rememberOnline);
        update();
      })
      .catch(() => {});
  }
  ready = true;
  restoreQueue();
  applySound();
  layout();
  paint();
  bar();
  adapt();
}
function layout() {
  $("#side").innerHTML =
    '<div class="brand">' +
    icon("AudioLines", 33) +
    "PULSE</div>" +
    [
      ["home", "House", "Главная"],
      ["lib", "Library", "Медиатека"],
      ["likes", "Heart", "Мне нравится"],
      ["recent", "History", "История"],
      ["stats", "BarChart3", "Статистика"],
    ]
      .map(([k, i, t]) => item("go", i, t, k, route === k ? "active" : ""))
      .join("") +
    item("sources", "Globe", "Источники") +
    '<div class="caption">Плейлисты</div>' +
    item("new", "Plus", "Создать плейлист") +
    p.lists
      .map((l) =>
        item(
          "list",
          "ListMusic",
          l.name,
          l.id,
          route === "list" && param === l.id ? "active" : "",
        ),
      )
      .join("") +
    '<div class="bottom">' +
    item("visual", "AudioWaveform", "Визуализация") +
    item("sound", "SlidersVertical", "Настройки звука") +
    item("user", "UserRound", "Профили") +
    "<p>" +
    (db ? "Локальная медиатека" : "Без сохранения") +
    "</p></div>";
  $("#avatar").innerHTML = av(p);
  $("#avatar").title = p.name + " · Профили";
  $("#find span").innerHTML = icon("Search", 19);
  $("#hamb").innerHTML = icon("Menu");
  $("#add").innerHTML = icon("Plus", 19) + "<span>Добавить музыку</span>";
}
function go(where, key = "") {
  searchMode(false);
  cancelQuery();
  close();
  document.body.classList.remove("open");
  route = where;
  param = key;
  $("#query").value = "";
  scope = "tracks";
  layout();
  paint();
  scrollTo(0, 0);
}
const coverList = (l) =>
  l.cover
    ? img(l)
    : '<div class="mosaic">' +
      Array.from({ length: 4 }, (_, j) =>
        img(resolve(l.ids)[j % l.ids.length] || catalog[j]),
      ).join("") +
      "</div>";
function card(
  t,
  cmd = "start",
  key = t.id,
  a = t.title,
  b = t.artist,
  art = img(t),
) {
  return (
    '<button class="card ' +
    (cmd === "start" && t === now && !player.paused ? "playing" : "") +
    '"' +
    attr(cmd, key) +
    '><div class="cardpic">' +
    art +
    '<span class="disc">' +
    icon(
      cmd === "start" && t === now && !player.paused ? "Pause" : "Play",
      18,
      true,
    ) +
    "</span></div>" +
    meta(a, b) +
    "</button>"
  );
}
function rows(arr, kind = "normal") {
  return arr
    .map((t, i) => {
      let edit = kind === "edit",
        q = kind === "queue";
      return (
        '<div class="row ' +
        (t === now ? "current" : "") +
        '" data-id="' +
        esc(t.id) +
        '" data-idx="' +
        i +
        '" ' +
        (edit ? 'draggable="true"' : "") +
        '><span class="num">' +
        (edit
          ? icon("GripVertical", 17)
          : t === now && !player.paused
            ? icon("AudioLines", 17)
            : String(i + 1).padStart(2, "0")) +
        '</span><button class="song"' +
        attr(q ? "jump" : "start", q ? i : t.id) +
        ">" +
        img(t) +
        meta(t.title, t.artist) +
        '</button><span class="album cut">' +
        esc(t.online ? sourceName(t) + " · онлайн" : t.album || t.genre || "") +
        "</span>" +
        (edit
          ? btn("up", "ArrowUp", "Выше", i) +
            btn("down", "ArrowDown", "Ниже", i)
          : "") +
        btn(
          "like",
          "Heart",
          like(t) ? "Убрать отметку" : "Мне нравится",
          t.id,
          like(t) ? "hot" : "faint",
          "",
          19,
          like(t),
        ) +
        "<time>" +
        clock(t.duration) +
        "</time>" +
        (q
          ? btn("unqueue", "X", "Убрать из очереди", i)
          : btn("more", "Ellipsis", "Действия", t.id)) +
        "</div>"
      );
    })
    .join("");
}
function empty(title, desc, cmd = "import", label = "Добавить музыку") {
  return (
    '<div class="empty"><h3>' +
    esc(title) +
    "</h3><p>" +
    esc(desc) +
    "</p>" +
    action(cmd, "Plus", label) +
    "</div>"
  );
}
function paint() {
  if (netSearch.on) return paintOnline();
  const q = $("#query").value.trim().toLowerCase(),
    lib = route === "lib";
  let a = tracks.slice(),
    title = "",
    head = "",
    html = "",
    tools = "",
    edit = false;
  const sorted = (arr) =>
    arr
      .slice()
      .sort((x, y) =>
        sort === "new"
          ? y.added - x.added
          : sort === "duration"
            ? y.duration - x.duration
            : sort === "plays"
              ? stats(y).plays - stats(x).plays
              : (x[sort] || "").localeCompare(y[sort] || "", "ru"),
      );
  if (q) {
    a = a.filter((t) =>
      [t.title, t.artist, t.album, t.genre].join(" ").toLowerCase().includes(q),
    );
    title = "Результаты поиска";
  } else if (route === "home") {
    const recent = resolve([...new Set(p.history.map((h) => h.id))]).slice(
      0,
      12,
    );
    const picks = recent.length >= 3 ? recent : sorted(a).slice(0, 12);
    html =
      '<div class="hero"><canvas id="ribbon"></canvas><div><div class="eyebrow">' +
      icon("AudioLines", 17) +
      " PULSE FLOW</div><h1>Моя волна</h1><p>" +
      (flow && !player.paused
        ? "Сейчас играет · " + esc(p.flow)
        : p.name === "Слушатель"
          ? "Музыка из твоей коллекции в твоём ритме"
          : esc(p.name) + ", это твой персональный микс") +
      '</p><div class="flex">' +
      action(
        "flow",
        flow && !player.paused ? "Pause" : "Play",
        flow && !player.paused ? "Пауза" : "Слушать",
        "",
        "pill",
      ) +
      btn("flowopts", "SlidersHorizontal", "Настроить волну", "", "sub") +
      "</div></div></div>";
    if (picks.length)
      html +=
        part(
          recent.length >= 3 ? "Недавно слушали" : "В медиатеке",
          "go",
          recent.length >= 3 ? "recent" : "lib",
        ) +
        '<div class="strip">' +
        picks.map((t) => card(t)).join("") +
        "</div>";
    if (p.lists.length)
      html +=
        part("Мои плейлисты") +
        '<div class="strip">' +
        p.lists
          .map((l) =>
            card(l, "list", l.id, l.name, l.ids.length + " тр.", coverList(l)),
          )
          .join("") +
        "</div>";
    a = sorted(a);
    html += part("Треки", "go", "lib");
  } else if (lib) {
    title = "Медиатека";
    tools = tabs(
      "scope",
      [
        ["tracks", "Треки"],
        ["artist", "Исполнители"],
        ["album", "Альбомы"],
        ["genre", "Жанры"],
        ["lists", "Плейлисты"],
      ],
      scope,
    );
    if (scope === "lists") {
      tools +=
        action("new", "Plus", "Новый плейлист") +
        " " +
        action("restore", "Upload", "Импорт");
      html =
        '<div class="grid">' +
        p.lists
          .map((l) =>
            card(l, "list", l.id, l.name, l.ids.length + " тр.", coverList(l)),
          )
          .join("") +
        "</div>";
      a = [];
    } else if (scope !== "tracks") {
      const keys = [...new Set(a.map((t) => t[scope] || "Без названия"))];
      html =
        '<div class="grid">' +
        keys
          .map((k) => {
            const group = a.filter((t) => (t[scope] || "Без названия") === k);
            return card(group[0], "group", k, k, group.length + " тр.");
          })
          .join("") +
        "</div>";
      a = [];
    }
  } else if (route === "likes") {
    title = "Мне нравится";
    a = resolve(p.likes);
  } else if (route === "recent") {
    title = "История";
    a = resolve([...new Set(p.history.map((h) => h.id))]);
    tools =
      part("Недавно прослушанные") +
      action("clear", "Trash2", "Очистить историю");
  } else if (route === "stats") {
    title = "Статистика";
    const sums = Object.values(p.stats);
    a = tracks
      .filter((t) => stats(t).seconds > 0)
      .sort((x, y) => stats(y).seconds - stats(x).seconds)
      .slice(0, 10);
    const days = Array.from({ length: 7 }, (_, i) => {
      let d = new Date();
      d.setDate(d.getDate() - 6 + i);
      return [
        d.toLocaleDateString("ru", { weekday: "short" }),
        p.days[d.toDateString()] || 0,
      ];
    });
    html =
      '<div class="grid section">' +
      [
        ["Время", lengthText(sums.reduce((s, t) => s + t.seconds, 0))],
        ["Прослушивания", sums.reduce((s, t) => s + t.plays, 0)],
        ["В избранном", p.likes.length],
      ]
        .map(
          ([k, v]) =>
            '<div class="panel"><p>' +
            k +
            '</p><div class="metric">' +
            v +
            "</div></div>",
        )
        .join("") +
      "</div>" +
      part("Последние 7 дней") +
      '<div class="panel" style="padding-bottom:42px"><div class="chart">' +
      days
        .map(
          ([day, n]) =>
            '<div title="' +
            lengthText(n) +
            '" style="height:' +
            Math.max(2, (100 * n) / Math.max(1, ...days.map((d) => d[1]))) +
            '%"><small>' +
            day +
            "</small></div>",
        )
        .join("") +
      "</div></div>" +
      part("Топ по времени прослушивания");
  } else if (route === "list") {
    const l = list(param);
    if (!l) return go("lib");
    edit = true;
    a = resolve(l.ids);
    head =
      '<div class="group">' +
      (l.cover
        ? img(l)
        : '<div style="width:125px;height:125px;overflow:hidden;border-radius:16px">' +
          coverList(l) +
          "</div>") +
      '<div class="fill"><small>ПЛЕЙЛИСТ</small><h1>' +
      esc(l.name) +
      "</h1><p>" +
      esc(l.desc) +
      "</p></div></div>";
    tools =
      '<div class="actions">' +
      action("edit", "Pencil", "Изменить", l.id) +
      action("pick", "Plus", "Добавить", l.id) +
      action("export", "Download", "Экспорт", l.id) +
      btn("deleteList", "Trash2", "Удалить список", l.id) +
      "</div>";
  } else if (route === "group") {
    const [k, v] = param;
    a = tracks.filter((t) => (t[k] || "Без названия") === v);
    title = v;
    tools =
      action("go", "ChevronLeft", "Медиатека", "lib") +
      (k === "artist"
        ? " " + action("wiki", "Globe", "Об исполнителе", v)
        : "");
  }
  if (lib || q) a = sorted(a);
  if (a.length && (route !== "home" || q)) {
    tools +=
      '<div class="tools">' +
      action("all", "Play", "Слушать", "", "primary") +
      action("mix", "Shuffle", "Перемешать") +
      "<small>" +
      a.length +
      " тр. · " +
      lengthText(a.reduce((s, t) => s + t.duration, 0)) +
      "</small>" +
      (lib || q
        ? '<select id="sort" aria-label="Сортировка">' +
          [
            ["new", "Сначала новые"],
            ["title", "По названию"],
            ["artist", "По исполнителю"],
            ["duration", "По длине"],
            ["plays", "По прослушиваниям"],
          ]
            .map(
              ([k, v]) =>
                '<option value="' +
                k +
                '" ' +
                (sort === k ? "selected" : "") +
                ">" +
                v +
                "</option>",
            )
            .join("") +
          "</select>"
        : "") +
      "</div>";
  }
  shown = a;
  let blank = q
    ? empty("Совпадений нет", "Измените запрос или добавьте файлы")
    : route === "list"
      ? empty(
          "Плейлист пуст",
          "Выберите записи из медиатеки",
          "pick",
          "Выбрать треки",
        )
      : ["likes", "recent", "stats"].includes(route)
        ? empty(
            "Здесь пока пусто",
            "Слушайте треки и отмечайте их сердцем",
            "go",
            "К музыке",
          )
        : empty("Добавьте первый трек", "Выберите музыку на устройстве");
  view.innerHTML =
    (q
      ? '<div class="between netHint"><small>Найдено в медиатеке · ' +
        a.length +
        "</small>" +
        action("submitNet", "Globe", "Искать в интернете") +
        "</div>"
      : "") +
    head +
    (title ? "<h1>" + esc(title) + "</h1>" : "") +
    tools +
    html +
    (a.length
      ? rows(a, edit ? "edit" : "normal")
      : !q && lib && scope !== "tracks"
        ? ""
        : blank);
  dirty = true;
}
function controls() {
  return (
    '<div class="actions">' +
    btn("shuffle", "Shuffle", "Перемешивание", "", p.shuffle ? "active" : "") +
    btn("prev", "SkipBack", "Назад", "", "", "", 22, true) +
    btn(
      "play",
      player.paused ? "Play" : "Pause",
      player.paused ? "Слушать" : "Пауза",
      "",
      "play",
      "",
      21,
      true,
    ) +
    btn("next", "SkipForward", "Далее", "", "", "", 22, true) +
    btn(
      "repeat",
      p.repeat === 1 ? "Repeat1" : "Repeat",
      ["Повтор выключен", "Повтор трека", "Повтор очереди"][p.repeat],
      "",
      p.repeat ? "active" : "",
    ) +
    '</div><div class="progress"><time>0:00</time><label class="scrub"><canvas></canvas><input type="range" min="0" max="1000" value="0" aria-label="Перемотка" data-slide="seek"></label><time>' +
    clock(now?.duration) +
    "</time></div>"
  );
}
function bar() {
  $$(".netRow").forEach((row) => {
    row.querySelector(".netArt span").innerHTML = icon(
      row.dataset.id === now?.id && !player.paused ? "Pause" : "Play",
      17,
      true,
    );
  });

  if (!now) {
    $("#transport").innerHTML = action("import", "Plus", "Добавить музыку");
    return;
  }
  $("#transport").innerHTML =
    '<div class="flex fill"><button class="trackinfo" title="Открыть проигрыватель" data-do="visual">' +
    img(now) +
    meta(now.title, now.artist) +
    "</button>" +
    btn(
      "like",
      "Heart",
      "Мне нравится",
      now.id,
      like(now) ? "hot" : "",
      "",
      21,
      like(now),
    ) +
    "</div><div>" +
    controls() +
    '</div><div class="extras flex">' +
    btn("lyrics", "Mic2", "Текст песни", now.id, "less") +
    btn("sound", "SlidersVertical", "Звук") +
    btn("visual", "AudioLines", "Визуализация") +
    btn("queue", "ListMusic", "Очередь") +
    btn("mute", p.vol ? "Volume2" : "VolumeX", "Отключить звук", "", "sound") +
    '<input type="range" min="0" max="100" value="' +
    p.vol * 100 +
    '" data-slide="volume" aria-label="Громкость"></div>';
  if ($("#vcontrols")) $("#vcontrols").innerHTML = controls();
  if ($("#vtitle"))
    $("#vtitle").innerHTML = img(now, "tiny") + meta(now.title, now.artist);
  if ($("#qrows")) $("#qrows").innerHTML = rows(queue, "queue");
  if ($("#ribbon")) {
    $(".hero p").textContent =
      flow && !player.paused
        ? "Сейчас играет · " + p.flow
        : p.name === "Слушатель"
          ? "Музыка из твоей коллекции в твоём ритме"
          : p.name + ", это твой персональный микс";
    const b = $(".hero [data-do=flow]");
    b.innerHTML =
      icon(flow && !player.paused ? "Pause" : "Play") +
      "<span>" +
      (flow && !player.paused ? "Пауза" : "Слушать") +
      "</span>";
  }
  $$(".row").forEach((r) =>
    r.classList.toggle("current", r.dataset.id === now.id),
  );
  $$(".card[data-do=start]").forEach((b) => {
    b.classList.toggle("playing", b.dataset.k === now.id && !player.paused);
    b.querySelector(".disc").innerHTML = icon(
      b.classList.contains("playing") ? "Pause" : "Play",
      18,
      true,
    );
  });
  progress();
}
function adapt() {
  if (!now) return;
  vinyl.onload = () => {
    dirty = true;
    let color = "#b496ff";
    if (p.dynamic) {
      const c = document.createElement("canvas").getContext("2d");
      c.drawImage(vinyl, 0, 0, 14, 14);
      const d = c.getImageData(0, 0, 14, 14).data;
      let best = 0;
      for (let j = 0; j < d.length; j += 4) {
        const rgb = [d[j], d[j + 1], d[j + 2]],
          w = (Math.max(...rgb) - Math.min(...rgb)) * Math.max(...rgb);
        if (w > best) {
          best = w;
          color =
            "rgb(" + rgb.map((x) => Math.round(x * 0.62 + 96)).join(",") + ")";
        }
      }
    }
    p.accentColor = color;
    document.documentElement.style.setProperty("--accent", color);
    progress();
  };
  vinyl.src = pic(now);
}
function account() {
  if (!now || !loaded) return;
  let diff = player.currentTime - prevTime;
  prevTime = player.currentTime;
  if (diff <= 0 || diff > 2 || player.seeking) return;
  diff /= player.playbackRate;
  const st = (p.stats[now.id] ??= stats(now)),
    today = new Date().toDateString();
  st.seconds += diff;
  p.days[today] = (p.days[today] || 0) + diff;
  listen += diff;
  if (!logged && listen >= Math.min(3, now.duration * 0.5)) {
    logged = true;
    failedRuns = 0;
    st.plays++;
    p.history.unshift({ id: now.id, time: Date.now() });
    p.history.length = Math.min(300, p.history.length);
    if (now.online) {
      p.streamHistory ??= {};
      p.streamHistory[now.id] = now;
      const recent = new Set(p.history.map((h) => h.id));
      for (const key of Object.keys(p.streamHistory))
        if (!recent.has(key)) delete p.streamHistory[key];
    }
    save();
  }
}
function nextWave() {
  let pool = tracks.filter(
    (t) =>
      !p.banned.includes(t.id) &&
      (!t.online ||
        ((navigator.onLine || sourceKey(t) === "server") &&
          (sourceKey(t) !== "jam" || settings.jam) &&
          (sourceKey(t) !== "server" || settings.user))),
  );
  if (!pool.length) return null;
  if (!p.includeDemo && pool.some((t) => t.n === undefined))
    pool = pool.filter((t) => t.n === undefined);
  if (!pool.length) return null;
  let fresh = pool.filter(
    (t) => !queue.slice(Math.max(0, pos - 2), pos + 1).includes(t),
  );
  if (!fresh.length) fresh = pool.filter((t) => t !== now);
  if (fresh.length) pool = fresh;
  const fav = resolve(p.likes),
    seen = resolve(p.history.slice(0, 18).map((h) => h.id));
  const weights = pool.map((t) => {
    let s = stats(t),
      score =
        1 +
        3 * Number(like(t)) +
        Math.min(3, s.finished * 0.6 + s.seconds / 150) +
        2 * Number(fav.some((f) => f.artist === t.artist)) +
        Number(seen.some((f) => f.genre && f.genre === t.genre));
    if (p.genres.includes(t.genre)) score *= 4;
    score +=
      Math.log1p(s.plays) * 0.7 +
      Math.min(3, seen.filter((x) => x.artist === t.artist).length) * 0.4;
    if (p.flow === "Любимое") score *= like(t) ? 10 : 1;
    if (p.flow === "Тренировка" && t.bpm >= 120 && t.bpm <= 175) score *= 8;
    if (
      p.flow === "Концентрация" &&
      (/ambient|instrumental|lo.fi|classical/i.test(t.genre) ||
        (t.bpm > 55 && t.bpm <= 100))
    )
      score *= 6;
    if (p.flow === "Свой режим") {
      if (t.bpm)
        score *= 1 + 8 * Math.exp(-Math.abs(t.bpm - (p.target || 110)) / 16);
      if (
        p.favorite &&
        t.artist.toLowerCase().includes(p.favorite.toLowerCase())
      )
        score *= 8;
    }
    if (
      p.flow === "Баланс" &&
      p.days[new Date().toDateString()] > 1800 &&
      !s.plays
    )
      score *= 2;
    if (p.flow === "Новое" || p.flow === "Открытия") score /= 1 + s.plays * 3;
    if (
      (p.flow === "Энергично" && t.bpm >= 115) ||
      (p.flow === "Спокойно" && t.bpm && t.bpm < 100)
    )
      score *= 5;
    return score / (1 + 2 * s.skips);
  });
  let r = Math.random() * weights.reduce((a, b) => a + b, 0);
  return pool.find((t, i) => (r -= weights[i]) <= 0) || pool[0];
}
let streamTimer,
  processedURL = "",
  failedRuns = 0;
function openWidget(t, apple = false) {
  if (!t) return;
  const id = apple ? String(t.trackId) : t.id.slice(7);
  if (!(apple ? /^\d+$/.test(id) : /^[a-zA-Z0-9]+$/.test(id))) return;
  const src = apple
    ? "https://embed.music.apple.com/us/song/" + id + "?theme=dark"
    : "https://audius.co/embed/track/" + id + "?flavor=compact";
  player.pause();
  const provider = apple ? "Apple Music" : "Audius";
  show(
    apple ? "Фрагмент в Apple Music" : "Плеер Audius",
    '<iframe style="width:100%;border:0;border-radius:12px" height="' +
      (apple ? 175 : 240) +
      '" title="' +
      provider +
      '" src="' +
      src +
      '" allow="autoplay; encrypted-media" referrerpolicy="no-referrer"></iframe>' +
      "<p>Нажмите ▶ в плеере " +
      provider +
      ". При закрытии окна звук остановится.</p>" +
      netLink(apple ? t.trackViewUrl : t.link, "Открыть в " + provider),
    "widget",
  );
}
function streamFailed() {
  clearTimeout(streamTimer);
  document.body.classList.remove("buffering");
  loaded = false;
  bar();
  if (pos + 1 < queue.length && ++failedRuns < queue.length) {
    toast("Запись недоступна · включаю следующую");
    return start(queue[++pos]);
  }
  if (!navigator.onLine) return toast("Для этого трека нужен интернет.");
  if (modal.open) return toast("Поток недоступен. Повторите попытку.");
  show(
    "Поток недоступен",
    meta(now.title, now.artist) +
      "<p>Проверьте подключение источника или выберите другую запись.</p>" +
      '<div class="netOut">' +
      (sourceKey(now) === "audius"
        ? action("widget", "Play", "Плеер Audius", now.id, "primary")
        : "") +
      action("retryStream", "Repeat", "Повторить") +
      action("skipStream", "SkipForward", "Дальше") +
      "</div>",
  );
}
function watchStream(token, output) {
  clearTimeout(streamTimer);
  streamTimer = setTimeout(() => {
    if (seq !== token || player !== output || !loaded || player.paused) return;
    player.pause();
    if (output === processed) tryDirect(token);
    else streamFailed();
  }, 12000);
}
function tryDirect(token) {
  if (seq !== token || !loaded || player === direct) return;
  const pos = player.currentTime;
  selectOutput(direct);
  direct.src = processedURL;
  if (pos > 0) direct.currentTime = pos;
  watchStream(token, direct);
  direct
    .play()
    .then(() => {
      if (token !== seq || player !== direct) return;
      document.title = now.title + " · " + now.artist + " — PULSE";
      toast("Прямое воспроизведение без эквалайзера и анализа звука");
    })
    .catch((e) => {
      if (token === seq && loaded && e.name !== "AbortError") streamFailed();
    });
}
async function start(t) {
  clearTimeout(streamTimer);
  if (modal.open && modal.classList.contains("widget")) close();
  if (!t) return toast("Добавьте музыку или выберите запись");
  document.body.classList.remove("buffering");
  const token = ++seq;
  account();
  player.pause();
  loaded = false;
  engine().catch(() => {});
  now = t;
  processedURL = "";
  p.last = t.id;
  save();
  listen = 0;
  logged = false;
  prevTime = 0;
  adapt();
  bar();
  try {
    const result = sources.get(sourceKey(t)).play(t);
    const file = result instanceof Promise ? await result : result;
    if (token !== seq) return;
    if (!file) throw Error();
    if (t.online && sourceKey(t) !== "server" && !navigator.onLine)
      throw Error("offline");
    processedURL = t.online ? file : "";
    setSource(file);
    if (p.soft) player.volume = p.vol * 0.05;
    loaded = true;
    if (t.online) watchStream(token, processed);
    await player.play();
    if (token !== seq) return;
    if (t.online && isFinite(player.duration)) {
      t.duration = player.duration;
      bar();
    }
    document.title = t.title + " · " + t.artist + " — PULSE";
    if ("mediaSession" in navigator)
      navigator.mediaSession.metadata = new MediaMetadata({
        title: t.title,
        artist: t.artist,
        album: t.album,
        artwork: [{ src: pic(t) }],
      });
  } catch (e) {
    if (token === seq && e.name !== "AbortError") {
      if (t.online) {
        if (!loaded && !processedURL) streamFailed();
        else if (loaded && player === processed) tryDirect(token);
        return;
      }
      loaded = false;
      toast(
        t.online
          ? navigator.onLine
            ? "Поток недоступен. Попробуйте другую запись или откройте Audius."
            : "Для этого трека нужен интернет."
          : "Не удалось начать воспроизведение. Проверьте файл и нажмите ▶.",
      );
    }
  }
}
function begin(a, i = 0) {
  if (!a.length) return toast("Список пуст");
  flow = false;
  queue = a.slice();
  pos = Math.max(0, i);
  start(queue[pos]);
}
function toggle() {
  if (!loaded) return start(now);
  if (player.paused) {
    engine();
    player.play().catch(() => toast("Не удалось продолжить"));
  } else player.pause();
}
function move(d, auto = false) {
  if (!now) return;
  if (auto && p.repeat === 1) return start(now);
  if (
    !auto &&
    d === 1 &&
    loaded &&
    listen < Math.min(15, now.duration * 0.35)
  ) {
    const st = (p.stats[now.id] ??= stats(now));
    st.skips++;
    save();
  }
  if (flow && pos === queue.length - 1 && d > 0) {
    const t = nextWave();
    if (!t) {
      player.pause();
      return toast("В волне больше нет доступных треков");
    }
    queue.push(t);
    if (queue.length > 150) {
      queue.shift();
      pos--;
    }
  } else if (!flow && p.shuffle && queue.length > 1) {
    pos =
      (pos + 1 + Math.floor(Math.random() * (queue.length - 1))) % queue.length;
    return start(queue[pos]);
  } else if (auto && pos === queue.length - 1 && !p.repeat) return;
  pos = (pos + d + queue.length) % queue.length;
  start(queue[pos]);
}
for (const output of [processed, direct]) {
  const events = {};
  events.ontimeupdate = () => {
    account();
    progress();
    if (p.soft && player.duration > 0 && isFinite(player.duration))
      player.volume =
        p.vol *
        Math.min(
          1,
          player.currentTime / 1.5,
          Math.max(0, player.duration - player.currentTime) / 1.5,
        );
    syncLyrics();
  };
  events.onplay = () => {
    if (modal.open && modal.classList.contains("widget")) close();
    bar();
  };
  events.onwaiting = () => {
    if (now?.online) {
      document.body.classList.add("buffering");
      watchStream(seq, output);
    }
  };
  events.onplaying = () => {
    clearTimeout(streamTimer);
    document.body.classList.remove("buffering");
  };
  events.onpause = () => {
    document.body.classList.remove("buffering");
    bar();
    save();
  };
  events.onended = () => {
    if (now && loaded) {
      const st = (p.stats[now.id] ??= stats(now));
      if (listen >= now.duration * 0.75) st.finished++;
      save();
      move(1, true);
    }
  };
  events.onerror = () => {
    document.body.classList.remove("buffering");
    if (!player.error) return;
    if (loaded && now?.online) {
      if (player === processed && navigator.onLine) tryDirect(seq);
      else streamFailed();
      return;
    }
    if (loaded) {
      loaded = false;
      toast(
        now?.online
          ? "Не удалось открыть поток Audius. Выберите другую запись."
          : "Ошибка декодирования. Выберите другой файл.",
      );
      bar();
    }
  };
  for (const [name, handler] of Object.entries(events))
    output[name] = () => {
      if (output === player) handler();
    };
}
if ("mediaSession" in navigator)
  for (let [k, f] of Object.entries({
    play: () => {
      if (player.paused) toggle();
    },
    pause: () => player.pause(),
    nexttrack: () => move(1),
    previoustrack: () => move(-1),
    seekto: (e) => {
      if (loaded) player.currentTime = e.seekTime;
    },
  }))
    try {
      navigator.mediaSession.setActionHandler(k, f);
    } catch {}
window.addEventListener("pagehide", () => {
  if (db) save();
});
function visualPage() {
  if (!now) return toast("Сначала выберите трек");
  show(
    "Визуализация",
    '<div class="between"><div id="vtitle" class="flex fill"></div>' +
      btn("full", "Maximize2", "Во весь экран") +
      '</div><canvas id="screen"></canvas>' +
      tabs(
        "mode",
        modes.map((s, i) => [i, s]),
        p.mode,
      ) +
      '<div class="controls"><small>Чувствительность</small><input type="range" min="20" max="180" data-slide="sens" value="' +
      p.sensitivity * 100 +
      '"></div><div id="vcontrols"></div>',
    "visual",
  );
  bar();
}
const presets = {
  Ровно: hz.map(() => 0),
  Рок: [4, 3, 2, -1, -2, 0, 2, 4, 4, 3],
  Бас: [6, 5, 4, 1, 0, 0, 0, 0, 0, 0],
  Вокал: [-3, -2, -1, 0, 2, 3, 4, 2, 0, -1],
  Электроника: [4, 4, 2, 0, -2, -1, 1, 3, 4, 3],
};
function sound() {
  show(
    "Настройки звука",
    '<label><input id="soft" type="checkbox" ' +
      (p.soft ? "checked" : "") +
      "> Плавное начало и затухание · 1,5 с</label>" +
      tabs(
        "preset",
        Object.keys(presets).map((v) => [v, v]),
        Object.keys(presets).find((k) => String(presets[k]) === String(p.eq)),
      ) +
      '<div id="bands">' +
      hz
        .map(
          (v, i) =>
            "<label><span>" +
            v +
            " Гц · <b>" +
            p.eq[i] +
            ' дБ</b></span><input aria-label="' +
            v +
            ' Гц" data-slide="eq" data-i="' +
            i +
            '" type="range" min="-9" max="9" value="' +
            p.eq[i] +
            '"></label>',
        )
        .join("") +
      "</div>" +
      '<label>Баланс каналов<input type="range" data-slide="pan" min="-100" max="100" value="' +
      p.pan * 100 +
      '"></label><label>Скорость <b id="rate">' +
      p.speed +
      '×</b><input type="range" data-slide="speed" min="50" max="200" step="5" value="' +
      p.speed * 100 +
      '"></label>' +
      '<label style="display:flex"><input type="checkbox" id="norm" ' +
      (p.normalize ? "checked" : "") +
      ">Выравнивать громкость по сигналу</label><p>Для записей до 10 минут и 42 МБ. Уровень оценивается по первому каналу.</p>" +
      item(
        "sleep",
        "Timer",
        sleepAt
          ? "Таймер · " + new Date(sleepAt).toLocaleTimeString()
          : "Таймер сна",
      ),
    "wide",
  );
}
function flowOpts() {
  let genres = [...new Set(tracks.map((t) => t.genre).filter(Boolean))];
  show(
    "Моя волна",
    "<p>Музыка из вашей медиатеки. Учитываются любимые треки, исполнители, дослушивания и ранние пропуски этого профиля.</p>" +
      tabs(
        "mood",
        [
          "Баланс",
          "Любимое",
          "Новое",
          "Энергично",
          "Спокойно",
          "Тренировка",
          "Концентрация",
          "Свой режим",
        ].map((k) => [k, k]),
        p.flow,
      ) +
      (p.flow === "Свой режим"
        ? '<label>Темп, BPM<input type="number" min="50" max="220" id="target" value="' +
          (p.target || 110) +
          '"></label><label>Любимый исполнитель<input id="favorite" value="' +
          esc(p.favorite || "") +
          '"></label>'
        : "") +
      '<label style="display:flex"><input id="includeDemo" type="checkbox" ' +
      (p.includeDemo ? "checked" : "") +
      '>Смешивать демотреки с моей музыкой</label><p>Для настроения используем BPM из тегов или приблизительный анализ локального аудио. Отметьте любимые жанры.</p><div class="tabs">' +
      genres
        .map((g) =>
          action(
            "genre",
            p.genres.includes(g) ? "Check" : null,
            g,
            g,
            p.genres.includes(g) ? "active" : "",
          ),
        )
        .join("") +
      "</div>" +
      action("newFlow", "Play", "Запустить волну", "", "primary") +
      (p.banned.length
        ? item("unban", "Ban", "Вернуть исключённые треки · " + p.banned.length)
        : ""),
  );
}
function profiles() {
  show(
    "Профили",
    people
      .map(
        (x) =>
          '<button class="item"' +
          attr("switch", x.uid) +
          '><span class="avatar controls">' +
          av(x) +
          "</span>" +
          meta(
            x.name,
            x.likes.length + " отметок · " + x.lists.length + " плейлистов",
          ) +
          (x === p ? icon("Check") : "") +
          "</button>",
      )
      .join("") +
      item("newUser", "Plus", "Создать профиль") +
      item("editUser", "Pencil", "Изменить текущий профиль") +
      '<label style="display:flex"><input type="checkbox" id="dynamic" ' +
      (p.dynamic ? "checked" : "") +
      ">Подбирать цвет акцента по обложке</label><p>Профили хранятся в этом браузере и используют общую медиатеку. У каждого свои плейлисты, избранное, история, волна и настройки. Паролей и синхронизации между устройствами нет.</p>" +
      (installPrompt
        ? item("install", "MonitorDown", "Установить PULSE")
        : "") +
      item("restore", "Upload", "Импорт плейлиста") +
      item("sleep", "Timer", "Таймер сна") +
      item("demos", "AudioLines", "Восстановить демотреки") +
      (people.length > 1
        ? item("deleteUser", "Trash2", "Удалить текущий профиль")
        : ""),
  );
}
function activate(x) {
  rememberQueue();
  ++seq;
  player.pause();
  loaded = false;
  clearTimeout(sleepTimer);
  sleepAt = 0;
  p = x;
  netSearch.session.clear();
  netSearch.cache.clear();
  try {
    localStorage.setItem("pulse.activeUid", p.uid);
  } catch {}
  flow = false;
  restoreQueue();
  player.removeAttribute("src");
  player.load();
  if (sourceURL) URL.revokeObjectURL(sourceURL);
  peakData = null;
  applySound();
  save();
  go("home");
  bar();
  adapt();
  document.title = "PULSE · Музыка";
}
function form(type, key = "") {
  const obj = type === "edit" ? list(key) : type === "editUser" ? p : {};
  tagPicture = obj.avatar || obj.cover;
  show(
    {
      new: "Новый плейлист",
      edit: "Изменить плейлист",
      editUser: "Мой профиль",
      newUser: "Новый профиль",
    }[type],
    '<form id="editForm" data-kind="' +
      type +
      '" data-key="' +
      esc(key) +
      '"><label>' +
      (type.includes("User") ? "Имя" : "Название") +
      '<input name="name" required maxlength="70" value="' +
      esc(obj.name) +
      '"></label>' +
      (!type.includes("User")
        ? '<label>Описание<textarea name="desc" maxlength="400">' +
          esc(obj.desc) +
          "</textarea></label>"
        : "") +
      "<label>" +
      (type.includes("User") ? "Аватар" : "Обложка") +
      '<input id="photo" type="file" accept="image/jpeg,image/png,image/webp"></label><button class="primary">Сохранить</button></form>',
  );
}
function more(t) {
  selected = t;
  show(
    "О треке",
    '<div class="flex">' +
      img(t, "tiny") +
      meta(t.title, t.artist) +
      '</div><p style="margin:15px 0">' +
      esc(
        [
          t.album,
          t.genre,
          t.bpm ? t.bpm + " BPM" : "",
          t.format || (t.online ? sourceName(t) : "WAV"),
          clock(t.duration),
        ]
          .filter(Boolean)
          .join(" · "),
      ) +
      "</p>" +
      (t.online
        ? '<div class="netOut">' +
          (sourceKey(t) === "audius"
            ? action("widget", "Play", "Плеер Audius", t.id)
            : "") +
          (https(t.link) ? netLink(t.link, "Открыть в " + sourceName(t)) : "") +
          "</div>" +
          (!savedTrack(t.id)
            ? item("pin", "Plus", "Сохранить в медиатеку", t.id)
            : "")
        : "") +
      item("assign", "ListPlus", "Добавить в плейлист") +
      item("later", "ListMusic", "Слушать следующим") +
      item("lyrics", "Mic2", "Текст песни", t.id) +
      item("cover", "Image", "Найти обложку в интернете", t.id) +
      item("wiki", "Globe", "Об исполнителе", t.artist) +
      item("tags", "Pencil", "Изменить сведения") +
      item(
        "ban",
        "Ban",
        p.banned.includes(t.id) ? "Вернуть в волну" : "Не включать в волну",
      ) +
      (route === "list" && !netSearch.on && list(param)?.ids.includes(t.id)
        ? item("unlink", "X", "Убрать из плейлиста")
        : "") +
      (savedTrack(t.id)
        ? item("remove", "Trash2", "Удалить из медиатеки")
        : ""),
  );
}
function picker(l) {
  show(
    "Треки · " + l.name,
    tracks
      .map(
        (t) =>
          '<button class="item"' +
          attr("member", t.id) +
          ">" +
          img(t, "tiny") +
          meta(t.title, t.artist) +
          icon(l.ids.includes(t.id) ? "Check" : "Plus") +
          "</button>",
      )
      .join("") + action("close", null, "Готово", "", "primary"),
  );
}
function update() {
  save();
  layout();
  paint();
  bar();
}
function reorder(i, j) {
  const l = list(param);
  if (!l || j < 0 || j >= l.ids.length) return;
  l.ids.splice(j, 0, l.ids.splice(i, 1)[0]);
  update();
}
function del(t) {
  if (
    !confirm(
      "Убрать трек из общей медиатеки и списков всех профилей? Файл на диске останется.",
    )
  )
    return;
  tracks = tracks.filter((x) => x !== t);
  people.forEach((x) => {
    for (let k of ["likes", "banned"]) x[k] = x[k].filter((k) => k !== t.id);
    x.lists.forEach((l) => (l.ids = l.ids.filter((k) => k !== t.id)));
    x.history = x.history.filter((h) => h.id !== t.id);
    delete x.stats[t.id];
    if (x.streamHistory) delete x.streamHistory[t.id];
  });
  queue = queue.filter((x) => x !== t);
  if (t.online) netSearch.session.delete(t.id);
  if (now === t) {
    seq++;
    player.pause();
    loaded = false;
    player.removeAttribute("src");
    player.load();
    now = tracks[0];
    queue = tracks.slice();
    flow = false;
    peakData = null;
    adapt();
  }
  pos = Math.max(0, queue.indexOf(now));
  memoryFiles.delete(t.id);
  if (db)
    commit([], [t.id]).catch(() => toast("Не удалось сохранить удаление"));
  close();
  update();
}
async function thumbnail(file) {
  const bmp = await createImageBitmap(file),
    el = document.createElement("canvas"),
    s = Math.min(520, bmp.width, bmp.height);
  el.width = el.height = s;
  const w = Math.min(bmp.width, bmp.height);
  el.getContext("2d").drawImage(
    bmp,
    (bmp.width - w) / 2,
    (bmp.height - w) / 2,
    w,
    w,
    0,
    0,
    s,
    s,
  );
  bmp.close();
  return el.toDataURL("image/jpeg", 0.89);
}
async function ingest(files) {
  if (importing) return toast("Дождитесь текущего импорта");
  importing = true;
  const batch = Array.from(files),
    ids = new Set(tracks.map((t) => t.id)),
    fresh = [],
    data = [];
  try {
    for (const file of batch) {
      const key = [file.name, file.size, file.lastModified].join("|");
      if (
        ids.has(key) ||
        !(
          /\.(mp3|wav|flac|ogg|m4a|opus|aac|webm|oga)$/i.test(file.name) ||
          file.type.startsWith("audio/")
        )
      )
        continue;
      toast("Импорт · " + (fresh.length + 1) + " / " + batch.length, 16000);
      try {
        const probe = new Audio(),
          url = URL.createObjectURL(file);
        const duration = await new Promise((ok) => {
          const end = (v) => {
            clearTimeout(timer);
            ok(v);
          };
          const timer = setTimeout(() => end(0), 10000);
          probe.onloadedmetadata = () => end(probe.duration);
          probe.onerror = () => end(0);
          probe.src = url;
        });
        URL.revokeObjectURL(url);
        if (!duration || !isFinite(duration)) continue;
        const tags =
          (await parseTags(file, { duration: false }).catch(() => ({})))
            .common || {};
        let cover;
        if (tags.picture?.length)
          try {
            const art = tags.picture[0];
            cover = await thumbnail(new Blob([art.data], { type: art.format }));
          } catch {}
        const bits = file.name.replace(/\.[^.]+$/, "").split(/\s+[-–—]\s+/),
          artist = bits.length > 1 ? bits.shift() : "Неизвестный исполнитель";
        const t = {
          id: key,
          title: tags.title || bits.join(" - "),
          artist: tags.artist || tags.albumartist || artist,
          album: tags.album || "",
          genre: tags.genre?.[0] || "",
          bpm: tags.bpm || 0,
          cover,
          duration,
          added: Date.now(),
          format: file.name.split(".").pop().toUpperCase(),
        };
        fresh.push(t);
        ids.add(key);
        data.push([key, file]);
      } catch {}
    }
    tracks.push(...fresh);
    try {
      await commit(data);
    } catch {
      tracks = tracks.filter((t) => !fresh.includes(t));
      toast("Нет места для сохранения. Попробуйте меньшую подборку.", 5500);
      return;
    }
    if (!now && tracks.length) {
      now = tracks[0];
      adapt();
    }
    if (!loaded) {
      queue = tracks.slice();
      pos = queue.indexOf(now);
    }
    go("lib");
    bar();
    toast(
      "Добавлено: " +
        fresh.length +
        " · Пропущено: " +
        (batch.length - fresh.length),
    );
  } finally {
    importing = false;
  }
}
function exportList(l) {
  const data = JSON.stringify({ name: l.name, ids: l.ids, desc: l.desc }),
    a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
  a.download = l.name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
async function restore(file) {
  try {
    const text = await file.text();
    let name = file.name,
      ids = [],
      desc = "";
    if (/\.json$/i.test(file.name)) {
      const x = JSON.parse(text);
      if (!Array.isArray(x.ids)) throw Error();
      ids = x.ids;
      name = String(x.name || name);
      desc = String(x.desc || "");
    } else
      ids = text
        .split(/\r?\n/)
        .filter((s) => s.trim() && !s.startsWith("#"))
        .map(
          (s) =>
            tracks.find(
              (t) => t.id.split("|")[0] === s.trim().split(/[\\/]/).pop(),
            )?.id,
        );
    const found = [...new Set(ids.filter(savedTrack))];
    if (!found.length)
      return toast("Нет совпадений. Сначала добавьте исходные записи.");
    const l = { name: name + " (импорт)", ids: found, id: id(), desc };
    p.lists.push(l);
    save();
    go("list", l.id);
    toast("Найдено: " + found.length + " из " + ids.length);
  } catch {
    toast("Не удалось прочитать список");
  }
}
async function json(url) {
  const r = await fetch(url, {
    signal: AbortSignal.timeout(18000),
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) throw Error();
  return r.json();
}
const enc = encodeURIComponent;
let onlineToken = 0,
  lyricsTrack;
function network(kind, t) {
  const artist = kind === "wiki" ? t : t.artist,
    title = kind === "wiki" ? "" : t.title;
  if (kind === "lyrics" && t.n !== undefined)
    return show(
      "Текст песни",
      "<p>Инструментальная композиция. Для поиска текста выберите свою запись с вокалом.</p>",
    );
  const service = {
    wiki: "Википедия",
    cover: "iTunes или Википедию",
    lyrics: "LRCLIB",
  }[kind];
  show(
    { wiki: "Об исполнителе", cover: "Поиск обложки", lyrics: "Текст песни" }[
      kind
    ],
    "<p>Поиск через " +
      service +
      '. Сервис получит данные из полей ниже. Аудиофайл остаётся на устройстве.</p><form id="lookup"><label>Исполнитель<input name="artist" value="' +
      esc(artist) +
      '" required></label>' +
      (kind === "wiki"
        ? ""
        : '<label>Трек<input name="title" value="' +
          esc(title) +
          '" required></label>') +
      (kind === "cover"
        ? '<label>Альбом<input name="album" value="' +
          esc(t.album) +
          '"></label><label>Источник<select name="provider"><option value="apple">iTunes</option><option value="wiki" ' +
          (location.protocol === "file:" ? "selected" : "") +
          ">Википедия</option></select></label>"
        : "") +
      '<button class="primary">Найти</button></form><div id="net"></div>',
  );
  $("#lookup").onsubmit = async (e) => {
    e.preventDefault();
    const form = new FormData(e.target),
      a = form.get("artist").trim(),
      b = form.get("title")?.trim(),
      out = $("#net"),
      token = ++onlineToken;
    out.innerHTML = '<p style="margin-top:20px">Идёт поиск…</p>';
    try {
      if (kind === "wiki") {
        const url = (lang) =>
          "https://" +
          lang +
          ".wikipedia.org/api/rest_v1/page/summary/" +
          enc(a.replace(/ /g, "_"));
        const x = await json(url("ru")).catch(() => json(url("en")));
        if (!x.extract) throw Error();
        out.innerHTML =
          part(x.title) +
          "<p>" +
          esc(x.extract) +
          '</p><br><a href="' +
          esc(x.content_urls.desktop.page) +
          '" rel="noopener noreferrer" target="_blank">Читать в Википедии ↗</a>';
      } else if (kind === "cover") {
        let covers = [];
        if (form.get("provider") === "apple") {
          const x = await json(
            "https://itunes.apple.com/search?term=" +
              enc((a + " " + b).toLowerCase()).replaceAll("%20", "+") +
              "&entity=song&limit=5",
          );
          covers = x.results
            .filter((y) => y.artworkUrl100?.startsWith("https://"))
            .map((y) => ({ ...y, credit: "Apple" }));
        } else {
          const album = form.get("album").trim();
          const queries = [b + " (" + a + " song)", b + " (song)"];
          if (album) queries.unshift(album + " (album)", album);
          await Promise.all(
            queries.map(async (name) => {
              try {
                const page = await json(
                  "https://en.wikipedia.org/api/rest_v1/page/summary/" +
                    enc(name.replace(/ /g, "_")),
                );
                if (
                  page.thumbnail?.source?.startsWith(
                    "https://upload.wikimedia.org/",
                  ) &&
                  page.type !== "disambiguation" &&
                  !covers.some((x) => x.trackName === page.title)
                )
                  covers.push({
                    artworkUrl100: page.thumbnail.source,
                    trackName: page.title,
                    artistName: a,
                    collectionName: "Wikipedia",
                    trackViewUrl: page.content_urls.desktop.page,
                    credit: "Wiki",
                  });
              } catch {}
            }),
          );
        }
        if (!covers.length) throw Error();
        out.innerHTML =
          part("Выберите релиз") +
          covers
            .map(
              (y, i) =>
                '<div class="flex"><button type="button" class="item" data-pic="' +
                i +
                '"><img class="tiny" alt="" referrerpolicy="no-referrer" src="' +
                esc(y.artworkUrl100) +
                '">' +
                meta(y.trackName, y.artistName + " · " + y.collectionName) +
                '</button><a target="_blank" rel="noreferrer" href="' +
                esc(y.trackViewUrl) +
                '">' +
                y.credit +
                "</a></div>",
            )
            .join("");
        out.querySelectorAll("[data-pic]").forEach(
          (button) =>
            (button.onclick = async () => {
              const url = covers[button.dataset.pic].artworkUrl100;
              button.disabled = true;
              toast("Загружаю обложку…", 18000);
              try {
                async function loadArt(src) {
                  const res = await fetch(src, {
                    referrerPolicy: "no-referrer",
                    signal: AbortSignal.timeout(18000),
                  });
                  if (!res.ok) throw Error();
                  return thumbnail(await res.blob());
                }
                const result = url.includes("100x100")
                  ? await loadArt(url.replace("100x100", "500x500")).catch(() =>
                      loadArt(url),
                    )
                  : await loadArt(url);
                if (!out.isConnected || token !== onlineToken) return;
                t.cover = result;
                close();
                update();
                adapt();
                toast("Обложка обновлена");
              } catch {
                button.disabled = false;
                toast(
                  "Не удалось получить изображение. Выберите другой релиз.",
                );
              }
            }),
        );
      } else {
        const data = await json(
          "https://lrclib.net/api/search?artist_name=" +
            enc(a) +
            "&track_name=" +
            enc(b),
        );
        const x = data.sort(
          (x, y) =>
            Math.abs(x.duration - t.duration) -
            Math.abs(y.duration - t.duration),
        )[0];
        if (!x) throw Error();
        if (!out.isConnected || token !== onlineToken) return;
        lyricsTrack = t;
        const sync = x.syncedLyrics
          ?.split("\n")
          .map((l) => l.match(/^\[(\d+):(\d+(?:\.\d+)?)\]\s*(.*)/))
          .filter(Boolean);
        out.innerHTML =
          part(x.trackName) +
          "<p>" +
          esc(x.artistName) +
          ' · LRCLIB</p><div id="lyricbox">' +
          (sync?.length
            ? sync
                .map(
                  (m) =>
                    '<button class="verse"' +
                    attr("verse", Number(m[1]) * 60 + Number(m[2])) +
                    ">" +
                    esc(m[3] || "♪") +
                    "</button>",
                )
                .join("")
            : '<div class="lyrics">' +
              esc(x.plainLyrics || "Инструментальная запись") +
              "</div>") +
          "</div>";
        syncLyrics();
      }
    } catch {
      out.innerHTML =
        '<p style="margin-top:18px">Нет результата или сервис недоступен. Проверьте соединение, написание или смените источник, если он доступен.</p>';
    }
  };
}
function syncLyrics() {
  if (!$("#lyricbox") || lyricsTrack !== now) return;
  let node = $$(".verse")
    .filter((b) => Number(b.dataset.k) <= player.currentTime)
    .pop();
  if (node && !node.classList.contains("active")) {
    $(".verse.active")?.classList.remove("active");
    node.classList.add("active");
    const box = $("#lyricbox");
    box.scrollTop = node.offsetTop - box.offsetTop - box.clientHeight * 0.42;
  }
}
function swap(arr, v) {
  const i = arr.indexOf(v);
  if (i < 0) arr.unshift(v);
  else arr.splice(i, 1);
}
function randomize(a) {
  let b = a.slice();
  for (let i = b.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}
function editTags(t) {
  show(
    "Сведения о треке",
    '<form id="tags">' +
      [
        ["title", "Название"],
        ["artist", "Исполнитель"],
        ["album", "Альбом"],
        ["genre", "Жанр"],
        ["bpm", "Темп BPM"],
      ]
        .map(
          ([key, label]) =>
            "<label>" +
            label +
            "<input " +
            (key === "bpm"
              ? 'type="number" min="0" max="500" step="any"'
              : 'maxlength="160"') +
            ' name="' +
            key +
            '" value="' +
            esc(t[key]) +
            '" ' +
            (["title", "artist"].includes(key) ? "required" : "") +
            "></label>",
        )
        .join("") +
      '<label>Своя обложка<input type="file" id="photo" accept="image/png,image/jpeg,image/webp"></label><button class="primary">Сохранить</button></form>',
  );
  $("#tags").onsubmit = async (e) => {
    e.preventDefault();
    const obj = Object.fromEntries(new FormData(e.target));
    obj.bpm = Number(obj.bpm);
    if ($("#photo").files[0])
      try {
        obj.cover = await thumbnail($("#photo").files[0]);
      } catch {
        return toast("Неверное изображение");
      }
    Object.assign(t, obj);
    close();
    update();
    adapt();
  };
}
document.addEventListener("submit", async (e) => {
  if (e.target.id !== "editForm") return;
  e.preventDefault();
  const { kind, key } = e.target.dataset;
  const fields = new FormData(e.target),
    name = fields.get("name").trim();
  if (!name) return toast("Укажите название");
  if ($("#photo").files[0])
    try {
      tagPicture = await thumbnail($("#photo").files[0]);
    } catch {
      return toast("Не удалось открыть изображение");
    }
  if (kind.includes("User")) {
    const x = kind === "newUser" ? defaults(name) : p;
    x.name = name;
    x.avatar = tagPicture;
    if (x !== p) {
      people.push(x);
      activate(x);
    } else {
      close();
      update();
    }
  } else {
    let l = list(key) || { ids: [], id: id() };
    l.name = name;
    l.cover = tagPicture;
    l.desc = fields.get("desc");
    if (kind === "new") p.lists.push(l);
    save();
    go("list", l.id);
  }
});
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-do]");
  if (!b) {
    if (!e.target.closest("aside")) document.body.classList.remove("open");
    return;
  }
  const { do: cmd, k } = b.dataset,
    t = find(k);
  if (cmd !== "menu") document.body.classList.remove("open");
  if (netCommand(cmd, k)) return;
  switch (cmd) {
    case "menu":
      document.body.classList.toggle("open");
      break;
    case "go":
      go(k || "home");
      break;
    case "close":
      close();
      break;
    case "scope":
      scope = k;
      paint();
      break;
    case "group":
      go("group", [scope, k]);
      break;
    case "list":
      go("list", k);
      break;
    case "start":
      if (
        t === now &&
        loaded &&
        !flow &&
        queue.length === shown.length &&
        queue.every((x, j) => x === shown[j])
      )
        toggle();
      else begin(shown, shown.indexOf(t));
      break;
    case "play":
      toggle();
      break;
    case "prev":
      move(-1);
      break;
    case "next":
      move(1);
      break;
    case "shuffle":
      p.shuffle = !p.shuffle;
      if (flow) {
        queue = tracks.slice();
        pos = queue.indexOf(now);
        flow = false;
      }
      save();
      bar();
      break;
    case "repeat":
      p.repeat = (p.repeat + 1) % 3;
      bar();
      save();
      toast(["Повтор выключен", "Повтор трека", "Повтор очереди"][p.repeat]);
      break;
    case "mute":
      p.vol = p.vol ? 0 : 0.65;
      applySound();
      save();
      bar();
      break;
    case "all":
      begin(shown);
      break;
    case "mix":
      begin(randomize(shown));
      break;
    case "jump":
      pos = Number(k);
      start(queue[pos]);
      break;
    case "unqueue":
      if (Number(k) === pos) return toast("Сейчас играет этот трек");
      queue.splice(+k, 1);
      if (+k < pos) pos--;
      save();
      bar();
      break;
    case "queue":
      show(
        flow ? "Очередь волны" : "Очередь",
        '<div id="qrows">' + rows(queue, "queue") + "</div>",
      );
      break;
    case "later":
      queue.splice(pos + 1, 0, selected);
      save();
      close();
      toast("Трек добавлен следующим");
      break;
    case "like":
      if (!like(t)) rememberOnline(t);
      swap(p.likes, k);
      update();
      break;
    case "more":
      more(t);
      break;
    case "user":
      profiles();
      break;
    case "demos":
      for (const d of catalog) if (!find(d.id)) tracks.push({ ...d });
      if (!now) {
        now = tracks[0];
        queue = tracks.slice();
        pos = 0;
        adapt();
      }
      close();
      update();
      toast("Демотреки доступны в медиатеке");
      break;
    case "deleteUser":
      if (
        people.length > 1 &&
        confirm(
          "Удалить профиль «" +
            p.name +
            "», его плейлисты, избранное и историю? Это действие нельзя отменить.",
        )
      ) {
        people = people.filter((x) => x !== p);
        activate(people[0]);
      }
      break;
    case "switch":
      activate(people.find((x) => x.uid === k));
      break;
    case "newUser":
    case "editUser":
    case "new":
    case "edit":
      form(cmd, k);
      break;
    case "flowopts":
      flowOpts();
      break;
    case "mood":
      p.flow = k;
      save();
      flowOpts();
      break;
    case "genre":
      swap(p.genres, k);
      save();
      flowOpts();
      break;
    case "flow":
      if (flow) {
        toggle();
        break;
      }
    case "newFlow": {
      let x = nextWave();
      if (!x) return toast("Добавьте музыку или верните треки в волну");
      close();
      p.shuffle = false;
      p.repeat = 0;
      flow = true;
      queue = [x];
      pos = 0;
      start(x);
      break;
    }
    case "ban":
      swap(p.banned, selected.id);
      close();
      save();
      if (flow && now === selected && p.banned.includes(now.id)) move(1);
      break;
    case "unban":
      p.banned = [];
      save();
      flowOpts();
      break;
    case "pick":
      picker(list(param));
      break;
    case "member": {
      let l = list(param);
      if (l.ids.includes(k)) swap(l.ids, k);
      else l.ids.push(k);
      b.querySelector("svg:last-child").outerHTML = icon(
        l.ids.includes(k) ? "Check" : "Plus",
      );
      update();
      break;
    }
    case "assign":
      show(
        "Добавить в плейлист",
        p.lists.map((l) => item("put", "ListPlus", l.name, l.id)).join("") +
          item("quick", "Plus", "Новый плейлист"),
      );
      break;
    case "quick": {
      const name = prompt("Название плейлиста")?.trim();
      if (name) {
        rememberOnline(selected);
        p.lists.push({ id: id(), name, ids: [selected.id], desc: "" });
        close();
        update();
        toast("Плейлист создан");
      }
      break;
    }
    case "put": {
      const l = list(k);
      rememberOnline(selected);
      if (!l.ids.includes(selected.id)) l.ids.push(selected.id);
      close();
      update();
      toast("В плейлисте «" + l.name + "»");
      break;
    }
    case "unlink":
      swap(list(param).ids, selected.id);
      close();
      update();
      break;
    case "up":
    case "down":
      reorder(+k, +k + (cmd === "up" ? -1 : 1));
      break;
    case "deleteList":
      if (confirm("Удалить плейлист? Музыка останется в медиатеке.")) {
        p.lists = p.lists.filter((l) => l.id !== k);
        save();
        go("lib");
      }
      break;
    case "tags":
      editTags(selected);
      break;
    case "remove":
      del(selected);
      break;
    case "export":
      exportList(list(k));
      break;
    case "restore":
      close();
      $("#restore").click();
      break;
    case "import":
      show(
        "Добавить музыку",
        item("files", "FileMusic", "Выбрать файлы") +
          item("folder", "FolderPlus", "Добавить папку") +
          item("restore", "Upload", "Импорт JSON или M3U") +
          "<p>Можно перетащить аудиофайлы в окно. Для переноса списка сначала добавьте музыку. Плейлист содержит только ссылки на треки.</p>",
      );
      break;
    case "files":
    case "folder":
      close();
      $("#" + cmd).click();
      break;
    case "visual":
      visualPage();
      break;
    case "mode":
      p.mode = +k;
      save();
      $$(".visual .tabs button").forEach((x) =>
        x.classList.toggle("active", x === b),
      );
      dirty = true;
      break;
    case "full":
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        toast("Разверните окно браузера вручную");
      }
      break;
    case "sound":
      sound();
      break;
    case "preset":
      p.eq = presets[k].slice();
      applySound();
      save();
      sound();
      break;
    case "sleep":
      show(
        "Таймер сна",
        [15, 30, 45, 60, 90, 0]
          .map((n) => item("timer", "Timer", n ? n + " мин" : "Отключить", n))
          .join(""),
      );
      break;
    case "timer":
      clearTimeout(sleepTimer);
      sleepAt = 0;
      if (+k) {
        sleepAt = Date.now() + k * 60000;
        sleepTimer = setTimeout(() => {
          player.pause();
          sleepAt = 0;
        }, k * 60000);
      }
      close();
      toast(+k ? "Пауза через " + k + " мин" : "Таймер отключён");
      break;
    case "wiki":
    case "lyrics":
    case "cover":
      network(cmd, cmd === "wiki" ? k : t);
      break;
    case "verse":
      if (lyricsTrack !== now || !loaded) {
        flow = false;
        queue = tracks.slice();
        pos = tracks.indexOf(lyricsTrack);
        await start(lyricsTrack);
      }
      if (loaded) {
        player.currentTime = +k;
        if (player.paused) toggle();
      }
      break;
    case "clear":
      if (confirm("Очистить историю? Статистика сохранится.")) {
        p.history = [];
        p.streamHistory = {};
        update();
      }
      break;
    case "install":
      if (installPrompt) {
        await installPrompt.prompt();
        installPrompt = null;
        close();
      }
      break;
  }
});
document.oninput = (e) => {
  const b = e.target,
    v = +b.value;
  if (b.id === "target" || b.id === "favorite") {
    p[b.id] =
      b.id === "target" ? Math.max(50, Math.min(220, +b.value)) : b.value;
    save();
    return;
  }
  if (b.id === "soft") {
    p.soft = b.checked;
    applySound();
    save();
    return;
  }

  if (b.id === "query") {
    if (netSearch.on) cancelQuery();
    paint();
    scrollTo(0, 0);
    return;
  }
  switch (b.dataset.slide) {
    case "volume":
      p.vol = v / 100;
      break;
    case "seek":
      if (loaded && isFinite(player.duration)) {
        player.currentTime = (v * player.duration) / 1000;
        prevTime = player.currentTime;
        progress();
      }
      return;
    case "pan":
      p.pan = v / 100;
      break;
    case "eq":
      p.eq[b.dataset.i] = v;
      b.previousElementSibling.querySelector("b").textContent = v + " дБ";
      break;
    case "speed":
      p.speed = v / 100;
      $("#rate").textContent = p.speed + "×";
      break;
    case "sens":
      p.sensitivity = v / 100;
      dirty = true;
      return;
    default:
      return;
  }
  applySound();
};
document.onchange = (e) => {
  const b = e.target;
  if (b.id === "sort") {
    sort = b.value;
    paint();
  }
  if (b.id === "dynamic") {
    p.dynamic = b.checked;
    adapt();
    save();
  }
  if (b.id === "includeDemo") {
    p.includeDemo = b.checked;
    save();
  }
  if (b.id === "norm") {
    p.normalize = b.checked;
    applySound();
    save();
  }
  if (b.dataset.slide && b.dataset.slide !== "seek") {
    save();
    if (b.dataset.slide === "volume") bar();
  }
  if (["folder", "files", "restore"].includes(b.id) && b.files.length) {
    if (b.id === "restore") restore(b.files[0]);
    else ingest(b.files);
    b.value = "";
  }
};
let drag = -1;
document.ondragstart = (e) => {
  const row = e.target.closest(".row[draggable]");
  if (row) {
    drag = +row.dataset.idx;
    e.dataTransfer.setData("text/plain", String(drag));
  }
};
document.ondragend = () => (drag = -1);
document.ondragover = (e) => {
  e.preventDefault();
  if (e.dataTransfer.types.includes("Files") && !modal.open)
    document.body.classList.add("drag");
};
document.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove("drag");
};
document.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove("drag");
  if (e.dataTransfer.files.length && !modal.open) ingest(e.dataTransfer.files);
  else if (drag >= 0 && e.target.closest(".row[draggable]"))
    reorder(drag, +e.target.closest(".row").dataset.idx);
  drag = -1;
};
document.onkeydown = (e) => {
  if (
    e.target.matches("input,textarea,select") ||
    e.metaKey ||
    e.ctrlKey ||
    e.altKey
  )
    return;
  if (e.key === "Escape") {
    document.body.classList.remove("open");
    if (!modal.open && $("#query").value) go(route, param);
  }
  if (modal.open && !modal.classList.contains("visual")) return;
  if (e.code === "Space") {
    e.preventDefault();
    toggle();
  }
  if (e.key === "ArrowRight") move(1);
  if (e.key === "ArrowLeft") move(-1);
  if (e.key === "/" && !modal.open) {
    e.preventDefault();
    $("#query").focus();
  }
};
window.onbeforeinstallprompt = (e) => {
  e.preventDefault();
  installPrompt = e;
};
if (
  location.protocol === "https:" ||
  ["localhost", "127.0.0.1"].includes(location.hostname)
)
  navigator.serviceWorker?.register("./sw.js").catch(() => {});
initSearch();
boot();
