// The input stays local until a listener explicitly submits a web query.
const netSearch = {
  on: false,
  provider: "audius",
  term: "",
  items: [],
  status: "idle",
  offset: 0,
  more: false,
  request: null,
  session: new Map(),
  cache: new Map(),
};
function savedTrack(id) {
  return tracks.find((t) => t.id === id);
}
function rememberOnline(t) {
  if (!t?.online || savedTrack(t.id)) return;
  t.added = Date.now();
  tracks.unshift(t);
}
function netLink(url, title, cls = "") {
  return (
    '<a class="netLink ' +
    cls +
    '" href="' +
    esc(url) +
    '" target="_blank" rel="noopener noreferrer">' +
    esc(title) +
    " ↗</a>"
  );
}
function streamAddress(t) {
  if (!/^audius:[A-Za-z0-9]+$/.test(t.id)) throw Error("Invalid track");
  return (
    "https://api.audius.co/v1/tracks/" +
    t.id.slice(7) +
    "/stream?app_name=PULSE"
  );
}
function netImage(src) {
  if (!src || !/^https:\/\/([a-z0-9-]+\.)*mzstatic\.com\//i.test(src))
    return "";
  return (
    '<img loading="lazy" class="netPic" alt="" referrerpolicy="no-referrer" src="' +
    esc(src) +
    '">'
  );
}
function audioResult(x) {
  if (
    !x?.title ||
    !x.duration ||
    !x.id ||
    !/^[a-zA-Z0-9]+$/.test(x.id) ||
    x.is_unlisted ||
    x.is_delete ||
    x.is_stream_gated ||
    x.is_streamable === false ||
    x.access?.stream === false ||
    x.is_available === false
  )
    return;
  const id = "audius:" + x.id;
  const cached = find(id);
  if (cached) return cached;
  const t = {
    id,
    title: String(x.title),
    artist: String(x.user?.name || x.user?.handle || "Audius"),
    online: true,
    genre: String(x.genre || ""),
    album: "",
    duration: +x.duration,
    bpm: Math.round(Number(x.bpm) || 0),
    format: "Audius",
    link: "https://audius.co/" + String(x.permalink || "").replace(/^\/+/, ""),
  };
  netSearch.session.set(id, t);
  return t;
}
function searchMode(on) {
  netSearch.on = on;
  $("#internet").classList.toggle("active", on);
  $("#internet").setAttribute("aria-pressed", String(on));
  $("#query").placeholder = on ? "Трек или исполнитель" : "Поиск по медиатеке";
  if (!on) {
    netSearch.request?.abort();
    netSearch.request = null;
    if (netSearch.status === "loading") netSearch.status = "idle";
  }
}
function cancelQuery() {
  netSearch.request?.abort();
  netSearch.request = null;
  netSearch.items = [];
  netSearch.term = "";
  netSearch.offset = 0;
  netSearch.status = "idle";
  netSearch.more = false;
}
function webResult(t, i) {
  if (netSearch.provider === "apple") {
    return (
      '<div class="row appleRow"><span class="num">' +
      (i + 1) +
      "</span>" +
      '<button class="song"' +
      attr("applePlay", i) +
      '><span class="netArt">' +
      (netImage(t.artworkUrl100) || '<img alt="" src="pulse.svg">') +
      "<span>" +
      icon("Play", 17, true) +
      "</span></span>" +
      meta(t.trackName, t.artistName) +
      "</button>" +
      '<span class="album cut">' +
      esc(t.collectionName) +
      "</span><time>" +
      clock(t.trackTimeMillis / 1000) +
      "</time>" +
      action("applePlay", "Play", "Фрагмент", i) +
      "</div>"
    );
  }
  const saved = !!savedTrack(t.id);
  const playing = now === t && !player.paused;
  return (
    '<div class="row netRow ' +
    (now === t ? "current" : "") +
    '" data-id="' +
    esc(t.id) +
    '"><span class="num">' +
    (i + 1) +
    '</span><button class="song"' +
    attr("netplay", i) +
    '><span class="netArt">' +
    img(t) +
    "<span>" +
    icon(playing ? "Pause" : "Play", 17, true) +
    "</span></span>" +
    meta(t.title, t.artist) +
    '</button><span class="album cut">' +
    esc(t.genre) +
    "</span><time>" +
    clock(t.duration) +
    "</time>" +
    btn(
      "like",
      "Heart",
      "Мне нравится",
      t.id,
      like(t) ? "hot" : "faint",
      "",
      19,
      like(t),
    ) +
    btn(
      saved ? "more" : "pin",
      saved ? "Check" : "Plus",
      saved ? "В медиатеке" : "Сохранить в медиатеку",
      t.id,
      saved ? "hot" : "",
    ) +
    btn("more", "Ellipsis", "Действия", t.id) +
    "</div>"
  );
}
function paintOnline() {
  const s = netSearch,
    word = $("#query").value.trim(),
    apple = s.provider === "apple";
  shown = [];
  let html =
    '<div class="between"><h1>Поиск в интернете</h1>' +
    action("local", "Library", "Медиатека") +
    "</div>" +
    tabs(
      "provider",
      [
        ["audius", "Audius"],
        ["apple", "Apple Music"],
      ],
      s.provider,
    ) +
    '<p class="netHint">' +
    (apple
      ? "Нажмите на трек, чтобы послушать доступный фрагмент здесь. Полный доступ зависит от подписки и региона Apple Music."
      : "«+» сохранит ссылку в медиатеке. Аудио передаётся с серверов сети Audius.") +
    "</p>";
  if (!word) {
    html +=
      '<div class="empty"><h3>Что хочется послушать?</h3><p>Введите название трека или имя исполнителя в строку поиска и нажмите Enter.</p><div class="tabs suggestions">' +
      ["Skrillex", "Rammstein", "Lo-fi", "Techno", "Кино"]
        .map((w) => action("suggest", "Search", w, w))
        .join("") +
      "</div></div>";
  } else if (word !== s.term || s.status === "idle") {
    html +=
      '<div class="empty"><h3>' +
      esc(word) +
      "</h3><p>Запрос получит только выбранный сервис.</p>" +
      action("submitNet", "Search", "Найти", "", "primary") +
      "</div>";
  } else {
    if (s.items.length) {
      html +=
        '<div class="between section"><h2 class="cut">' +
        esc(word) +
        "</h2>" +
        (!apple ? action("netplay", "Play", "Слушать", 0, "primary") : "") +
        "</div>" +
        s.items.map(webResult).join("");
    }
    if (s.status === "loading")
      html +=
        '<div class="empty" role="status">Ищем в ' +
        (apple ? "Apple Music" : "Audius") +
        "…</div>";
    if (s.status === "error")
      html +=
        '<div class="empty"><h3>' +
        (navigator.onLine ? "Сервис не ответил" : "Нет подключения") +
        "</h3><p>" +
        (location.protocol === "file:"
          ? "Для сетевого поиска лучше открыть опубликованную версию PULSE."
          : "Попробуйте ещё раз или выберите другой источник.") +
        "</p>" +
        action("retryNet", "Repeat", "Повторить") +
        "</div>";
    if (s.status === "done" && !s.items.length)
      html +=
        '<div class="empty"><h3>Ничего не найдено</h3><p>Проверьте название или попробуйте другой каталог.</p>' +
        action(
          "provider",
          "Search",
          apple ? "Искать в Audius" : "Искать в Apple Music",
          apple ? "audius" : "apple",
        ) +
        "</div>";
    if (s.more && s.status === "done")
      html +=
        '<div class="controls section">' +
        action("moreNet", "Plus", "Показать ещё") +
        "</div>";
    html +=
      '<div class="netOut"><small>Искать также</small>' +
      netLink(
        "https://music.yandex.ru/search?text=" + encodeURIComponent(word),
        "Яндекс Музыка",
      ) +
      netLink(
        "https://music.youtube.com/search?q=" + encodeURIComponent(word),
        "YouTube Music",
      ) +
      "</div>";
  }
  view.innerHTML = html;
}
async function submitOnline(append = false) {
  const s = netSearch,
    word = $("#query").value.trim();
  searchMode(true);
  if (!word) {
    cancelQuery();
    paintOnline();
    $("#query").focus();
    return;
  }
  if (!append) {
    cancelQuery();
    scrollTo(0, 0);
  }
  s.term = word;
  s.status = "loading";
  s.request?.abort();
  const controller = new AbortController();
  s.request = controller;
  const apple = s.provider === "apple",
    limit = 20;
  const url = apple
    ? "https://itunes.apple.com/search?term=" +
      encodeURIComponent(word.toLowerCase()).replaceAll("%20", "+") +
      "&entity=song&limit=" +
      limit +
      (s.offset ? "&offset=" + s.offset : "")
    : "https://api.audius.co/v1/tracks/search?query=" +
      encodeURIComponent(word) +
      "&limit=" +
      limit +
      "&app_name=PULSE" +
      (s.offset ? "&offset=" + s.offset : "");
  paintOnline();
  const timer = setTimeout(() => controller.abort(), 25000);
  try {
    let batch = s.cache.get(url);
    if (!batch) {
      const response = await fetch(url, {
        signal: controller.signal,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
      if (!response.ok) throw Error();
      const payload = await response.json();
      batch = apple ? payload.results : payload.data;
      if (!Array.isArray(batch)) throw Error();
      if (s.cache.size >= 12) s.cache.delete(s.cache.keys().next().value);
      s.cache.set(url, batch);
    }
    if (s.request !== controller) return;
    const found = apple
      ? batch.filter((x) =>
          /^https:\/\/(music|itunes)\.apple\.com\//.test(x.trackViewUrl),
        )
      : batch.map(audioResult).filter(Boolean);
    const key = (x) => (apple ? x.trackId : x.id);
    const map = new Map(s.items.concat(found).map((t) => [key(t), t]));
    s.more = batch.length >= limit && map.size > s.items.length;
    s.offset += batch.length;
    s.items = [...map.values()];
    s.status = "done";
  } catch {
    if (s.request === controller) s.status = "error";
  } finally {
    clearTimeout(timer);
    if (s.request === controller) {
      s.request = null;
      paintOnline();
    }
  }
}
function netCommand(cmd, k) {
  const s = netSearch;
  switch (cmd) {
    case "internet":
      if (s.on && !$("#query").value) {
        searchMode(false);
        paint();
      } else submitOnline();
      break;
    case "local":
      searchMode(false);
      paint();
      $("#query").focus();
      break;
    case "provider":
      if (k !== s.provider) {
        s.provider = k;
        submitOnline();
      }
      break;
    case "suggest":
      $("#query").value = k;
      submitOnline();
      break;
    case "submitNet":
      submitOnline();
      break;
    case "retryNet":
      submitOnline(!!s.items.length);
      break;
    case "moreNet":
      submitOnline(true);
      break;
    case "pin":
      if (modal.open) close();
      rememberOnline(find(k));
      update();
      toast("Ссылка сохранена в медиатеке");
      break;
    case "applePlay":
      openWidget(s.items[+k], true);
      break;
    case "widget":
      openWidget(find(k));
      break;
    case "retryStream":
      close();
      start(now);
      break;
    case "skipStream":
      close();
      move(1);
      break;
    case "netplay":
      if (
        s.items[+k] === now &&
        loaded &&
        !flow &&
        queue.length === s.items.length &&
        queue.every((x, j) => x === s.items[j])
      )
        toggle();
      else begin(s.items, +k);
      break;
    default:
      return false;
  }
  return true;
}
function initSearch() {
  $("#internet").innerHTML = icon("Globe", 18) + "<span>Интернет</span>";
  $("#query").addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      submitOnline();
    }
    if (e.key === "Escape") {
      e.preventDefault();
      go(route, param);
    }
  });
  document.addEventListener(
    "error",
    (e) => {
      if (e.target?.matches?.("img.netPic")) {
        const t = find(e.target.closest(".row")?.dataset.id);
        e.target.classList.remove("netPic");
        e.target.src = t ? pic(t) : poster(2);
      }
    },
    true,
  );
}
