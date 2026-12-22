const sources = new Map(),
  settings = { jam: "", quality: "mp32", cloud: "", user: "" };
const providerEncode = encodeURIComponent;
const sourceKey = (t) => t.provider || (t.online ? "audius" : "local");
function registerMusicProvider(key, label, search, play, enabled = () => true) {
  sources.set(key, {
    key,
    label,
    search,
    play,
    enabled,
    metadata: (t) => ({
      title: t.title,
      album: t.album,
      artist: t.artist,
      duration: t.duration,
      cover: pic(t),
    }),
  });
}
function sourceName(t) {
  return sources.get(sourceKey(t))?.label || "Источник";
}
async function getJSON(url, signal) {
  const r = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!r.ok) throw Error();
  return r.json();
}
const match = (t, q) =>
  [t.title, t.artist, t.album, t.genre]
    .join(" ")
    .toLowerCase()
    .includes(q.toLowerCase());
registerMusicProvider(
  "local",
  "На устройстве",
  (q) => tracks.filter((t) => !t.online && match(t, q)),
  (t) =>
    t.n !== undefined ? synth(t) : memoryFiles.get(t.id) || read("files", t.id),
);
registerMusicProvider(
  "audius",
  "Audius",
  async (q, s, o) => {
    const data = await getJSON(
      "https://api.audius.co/v1/tracks/search?query=" +
        providerEncode(q) +
        "&limit=20&app_name=PULSE" +
        (o ? "&offset=" + o : ""),
      s,
    );
    return data.data.map(audioResult).filter(Boolean);
  },
  streamAddress,
);
registerMusicProvider(
  "apple",
  "Apple Music",
  async (q, s, o) => {
    const data = await getJSON(
      "https://itunes.apple.com/search?term=" +
        providerEncode(q.toLowerCase()).replaceAll("%20", "+") +
        "&entity=song&limit=20" +
        (o ? "&offset=" + o : ""),
      s,
    );
    return data.results
      .filter(
        (x) =>
          /^https:\/\/music\.apple\.com\//.test(x.trackViewUrl) && x.trackId,
      )
      .map((x) => ({
        ...x,
        provider: "apple",
        preview: true,
        id: "apple:" + x.trackId,
        title: x.trackName,
        artist: x.artistName,
        album: x.collectionName,
        duration: x.trackTimeMillis / 1000,
        cover: x.artworkUrl100,
      }));
  },
  (t) => openWidget(t, true),
);
const https = (x) =>
  typeof x === "string" &&
  /^https:\/\//.test(x) &&
  !new URL(x).username &&
  !new URL(x).password;
registerMusicProvider(
  "cloud",
  "Облако",
  async (q, s) => {
    const rows = await getJSON(settings.cloud, s);
    return rows
      .filter((x) => https(x.url) && x.title && match(x, q))
      .map((x) => ({
        provider: "cloud",
        id: "cloud:" + x.url,
        online: true,
        url: x.url,
        title: String(x.title),
        artist: String(x.artist || "Без исполнителя"),
        genre: String(x.genre || ""),
        album: String(x.album || ""),
        cover: https(x.cover) ? x.cover : "",
        bpm: +x.bpm || 0,
        duration: +x.duration || 0,
      }));
  },
  (t) => t.url,
  () => !!settings.cloud,
);
async function jam(query, s) {
  const data = await getJSON(
    "https://api.jamendo.com/v3.0/tracks/?client_id=" +
      providerEncode(settings.jam) +
      "&format=json&audioformat=" +
      settings.quality +
      "&" +
      query,
    s,
  );
  if (data.headers.status !== "success") throw Error();
  return data.results;
}
registerMusicProvider(
  "jam",
  "Jamendo",
  async (q, s, o) =>
    (await jam("search=" + providerEncode(q) + "&limit=20&offset=" + o, s))
      .filter((x) => x.audio)
      .map((x) => ({
        id: "jam:" + x.id,
        provider: "jam",
        online: true,
        title: x.name,
        artist: x.artist_name,
        album: x.album_name,
        cover: x.image,
        duration: +x.duration,
        link: x.shareurl,
      })),
  async (t) => {
    if (!settings.jam) throw Error();
    const url = (
      await jam(
        "id=" + providerEncode(t.id.slice(4)),
        AbortSignal.timeout(12000),
      )
    )[0]?.audio;
    if (!https(url)) throw Error();
    return url;
  },
  () => !!settings.jam,
);
async function api(path, body, signal) {
  const r = await fetch("/api/" + path, {
    method: body ? "POST" : "GET",
    headers: { "X-Pulse": "1" },
    body: body instanceof File ? body : JSON.stringify(body),
    cache: "no-store",
    signal:
      signal || AbortSignal.timeout(body instanceof File ? 180000 : 12000),
  });
  if (!r.ok)
    throw Error(
      r.status === 401
        ? "Проверьте логин и пароль сервера"
        : "Ошибка сервера " + r.status,
    );
  return r.json();
}
function serverTrack(x) {
  return {
    ...x,
    provider: "server",
    id: "server:" + x.key,
    online: true,
    cover: x.cover ? "/api/art/" + x.key : "",
    format: "PULSE",
  };
}
registerMusicProvider(
  "server",
  "Сервер",
  async (q, s) =>
    (await api("library?q=" + providerEncode(q), undefined, s)).tracks.map(
      serverTrack,
    ),
  (t) => "/api/audio/" + t.key,
  () => !!settings.user,
);
function settingsPage() {
  show(
    "Источники",
    "<p>Поиск «Все» отправляет запрос подключённым каталогам. Настройки подключения действуют в этой вкладке.</p>" +
      '<label>Jamendo · публичный Client ID<input id="jam" autocomplete="off" value="' +
      esc(settings.jam) +
      '"></label><label>Качество Jamendo<select id="quality">' +
      [
        ["mp31", "MP3 96"],
        ["mp32", "MP3 VBR"],
        ["ogg", "Ogg"],
        ["flac", "FLAC"],
      ]
        .map(
          ([k, v]) =>
            '<option value="' +
            k +
            '" ' +
            (settings.quality === k ? "selected" : "") +
            ">" +
            v +
            "</option>",
        )
        .join("") +
      "</select></label>" +
      '<label>Облако · открытый HTTPS-каталог JSON с CORS<input id="cloud" placeholder="https://…" value="' +
      esc(settings.cloud) +
      '"></label><p>Массив записей с title, artist, url и необязательными album, cover, duration, bpm. Используйте только публичные ссылки без секретов.</p>' +
      action("config", "Check", "Применить") +
      (document.querySelector("meta[name=pulse-server]")
        ? "<hr><h3>Сервер PULSE</h3>" +
          (settings.user
            ? "<p>" +
              esc(settings.user) +
              '</p><label>Загрузить аудио<input type="file" id="sendFiles" multiple accept="audio/*"></label><p id="uploadStatus"></p>' +
              item(
                "sync",
                "Repeat",
                "Обновить коллекцию и объединить плейлисты и лайки",
              ) +
              item("logout", "X", "Выйти из аккаунта")
            : '<label>Логин<input id="loginName" value="pulse"></label><label>Пароль<input type="password" id="loginPass"></label>' +
              action("login", "UserRound", "Войти"))
        : "<p>Для личного сервера откройте PULSE по адресу запущенного сервера.</p>"),
  );
  const input = $("#sendFiles");
  if (input)
    input.onchange = async () => {
      const status = $("#uploadStatus");
      input.disabled = true;
      let n = 0;
      for (const file of input.files) {
        try {
          status.textContent = "Загрузка · " + file.name;
          rememberOnline(
            serverTrack(
              await api("upload?name=" + providerEncode(file.name), file),
            ),
          );
          n++;
        } catch {}
      }
      status.textContent = "Загружено " + n + " из " + input.files.length;
      input.disabled = false;
      update();
    };
}
async function accountAction(cmd) {
  try {
    if (cmd === "config") {
      const cloud = $("#cloud").value.trim();
      if (cloud && !https(cloud)) throw Error("Нужен адрес HTTPS");
      Object.assign(settings, {
        cloud,
        jam: $("#jam").value.trim(),
        quality: $("#quality").value,
      });
      close();
      netSearch.provider = "all";
      cancelQuery();
      paint();
      return toast("Источники обновлены");
    }
    if (cmd === "logout") {
      await api("logout", {});
      settings.user = "";
      player.pause();
      if (now && sourceKey(now) === "server") {
        loaded = false;
        player.removeAttribute("src");
        player.load();
      }
      netSearch.provider = "all";
      cancelQuery();
      paint();
      return settingsPage();
    }
    if (cmd === "login")
      settings.user = (
        await api("login", {
          name: $("#loginName").value,
          password: $("#loginPass").value,
        })
      ).name;
    const data = await api("library");
    settings.user = data.name;
    data.tracks.map(serverTrack).forEach(rememberOnline);
    if (cmd === "sync") {
      const old = (await api("sync")) || { likes: [], lists: [] };
      const allowed = new Set(data.tracks.map((t) => "server:" + t.key));
      const valid = (k) => allowed.has(k);
      const merge = (a, b) => [...new Set([...a, ...b.filter(valid)])];
      p.likes = merge(p.likes, old.likes);
      for (const l of old.lists) {
        if (typeof l.id !== "string" || !/^[-a-z0-9]+$/i.test(l.id)) continue;
        const target = list(l.id);
        if (target) target.ids = merge(target.ids, l.ids);
        else
          p.lists.push({
            id: l.id,
            name: String(l.name),
            ids: merge([], l.ids),
            desc: "",
          });
      }
      await api("sync", {
        likes: p.likes.filter(valid),
        lists: p.lists
          .map((l) => ({ id: l.id, name: l.name, ids: l.ids.filter(valid) }))
          .filter((l) => l.ids.length),
      });
    }
    update();
    settingsPage();
    toast("Записей на сервере · " + data.tracks.length);
  } catch (e) {
    toast(e.message);
  }
}
const norm = (v) =>
  String(v || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");
async function submitOnline(append = false) {
  const s = netSearch,
    q = $("#query").value.trim();
  searchMode(true);
  if (!append) {
    cancelQuery();
    scrollTo(0, 0);
  }
  if (!q) {
    paintOnline();
    return;
  }
  const controller = (s.request = new AbortController()),
    signal = AbortSignal.any([controller.signal, AbortSignal.timeout(14000)]);
  s.status = "loading";
  s.term = q;
  s.errors = [];
  s.more = false;
  const offset = s.offset,
    all = s.provider === "all";
  const active = [...sources.values()].filter(
    (x) => x.enabled() && (all || x.key === s.provider),
  );
  const groups = append ? s.groups.slice() : [];
  if (!append && (all || s.provider === "local"))
    for (const l of p.lists)
      if (norm(l.name).includes(norm(q)))
        groups.push({ name: l.name, local: l.id });
  s.groups = groups;
  const results = new Map(),
    initial = s.items.slice();
  const render = () => {
    if (controller !== s.request) return;
    const unique = new Map();
    for (const t of [
      ...initial,
      ...active.flatMap((x) => results.get(x.key) || []),
    ].sort((a, b) => Number(!!a.preview) - Number(!!b.preview))) {
      const key = norm(t.title) ? norm(t.artist) + "|" + norm(t.title) : t.id;
      if (!unique.has(key)) unique.set(key, t);
      if (t.online) netSearch.session.set(t.id, t);
    }
    s.items = [...unique.values()];
    paintOnline();
  };
  render();
  const tasks = active.map(async (x) => {
    try {
      let batch = await x.search(q, signal, offset);
      if (controller !== s.request) return;
      if (batch.length >= 20 && ["apple", "audius", "jam"].includes(x.key))
        s.more = true;
      results.set(
        x.key,
        batch.map((t) => savedTrack(t.id) || t),
      );
      render();
    } catch {
      s.request === controller &&
        s.errors.push(
          x.label +
            (x.key === "apple" && location.protocol === "file:"
              ? " (откройте через сервер PULSE)"
              : ""),
        );
    }
  });
  if (all || s.provider === "audius")
    tasks.push(
      (async () => {
        try {
          const r = await getJSON(
            "https://api.audius.co/v1/playlists/search?query=" +
              providerEncode(q) +
              "&limit=10&offset=" +
              offset,
            signal,
          );
          for (const x of r.data)
            if (
              !x.is_private &&
              /^[a-zA-Z0-9]+$/.test(x.id) &&
              !groups.some((g) => g.id === x.id)
            )
              groups.push({ id: x.id, name: x.playlist_name });
        } catch {
          if (s.request === controller) s.errors.push("Плейлисты Audius");
        }
      })(),
    );
  await Promise.allSettled(tasks);
  if (s.request !== controller) return;
  s.offset += 20;
  s.status =
    !results.size && !s.items.length && !s.groups.length ? "error" : "done";
  render();
  s.request = null;
}
function facets(s) {
  const items = s.items;
  let html = s.errors?.length
    ? "<p>Недоступно · " + esc(s.errors.join(", ")) + "</p>"
    : "";
  html += tabs(
    "facet",
    [
      ["title", "Треки"],
      ["artist", "Исполнители"],
      ["album", "Альбомы"],
      ["lists", "Плейлисты"],
    ],
    s.facet,
  );
  if (s.facet === "lists")
    return (
      html +
      (s.groups
        .map((g, i) =>
          item(
            "onlineList",
            "ListMusic",
            g.name + " · " + (g.local ? "Медиатека" : "Audius"),
            i,
          ),
        )
        .join("") || "<p>Нет плейлистов</p>")
    );
  if (s.facet !== "title") {
    const names = [...new Set(items.map((t) => t[s.facet]).filter(Boolean))];
    return (
      html +
      (names.map((n) => item("narrow", "Disc3", n, n)).join("") ||
        "<p>Нет результатов этой категории</p>")
    );
  }
  return html;
}
async function onlineList(g) {
  if (g.local) return go("list", g.local);
  const s = netSearch;
  cancelQuery();
  s.facet = "title";
  s.groups = [];
  s.errors = [];
  s.term = $("#query").value = g.name;
  s.status = "loading";
  paintOnline();
  const req = (s.request = new AbortController());
  try {
    const r = await getJSON(
      "https://api.audius.co/v1/playlists/" + g.id + "/tracks",
      AbortSignal.any([req.signal, AbortSignal.timeout(15000)]),
    );
    if (req !== s.request) return;
    s.items = r.data.map(audioResult).filter(Boolean);
    s.status = "done";
  } catch {
    if (s.request === req) s.status = "error";
  }
  if (s.request === req) paintOnline();
}
