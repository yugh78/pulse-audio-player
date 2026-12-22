import http from "node:http";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  renameSync,
  statSync,
  rmSync,
} from "node:fs";
import { pipeline } from "node:stream/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseFile, selectCover } from "./meta.mjs";
const root = fileURLToPath(new URL(".", import.meta.url)),
  data = process.env.PULSE_DATA || join(root, "data");
mkdirSync(data, { recursive: true, mode: 0o700 });
const token = () => randomBytes(32).toString("hex"),
  hash = (x) => createHash("sha256").update(x).digest(),
  sessions = new Map();
const users = process.env.PULSE_USERS
  ? JSON.parse(process.env.PULSE_USERS)
  : { pulse: token() };
if (!process.env.PULSE_USERS)
  console.log("Логин pulse | Пароль до перезапуска", users.pulse);
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};
function file(req, res, path, mime) {
  if (!existsSync(path)) return res.writeHead(404).end();
  const size = statSync(path).size;
  let start = 0,
    end = size - 1,
    r = req.headers.range;
  res.setHeader("Content-Type", mime);
  res.setHeader("Accept-Ranges", "bytes");
  if (r) {
    let m = /^bytes=(\d*)-(\d*)$/.exec(r);
    if (m) {
      start = m[1] ? +m[1] : Math.max(0, size - Number(m[2]));
      if (m[1] && m[2]) end = Math.min(end, +m[2]);
    }
    if (!m || start > end)
      return res.writeHead(416, { "Content-Range": "bytes */" + size }).end();
    res.setHeader("Content-Range", "bytes " + start + "-" + end + "/" + size);
  }
  res.writeHead(r ? 206 : 200, { "Content-Length": end - start + 1 });
  if (req.method === "HEAD") return res.end();
  createReadStream(path, { start, end })
    .on("error", () => res.destroy())
    .pipe(res);
}
async function body(req) {
  let b = "",
    n = 0;
  req.setEncoding("utf8");
  for await (const c of req) {
    if ((n += c.length) > 2000000) throw Error();
    b += c;
  }
  return JSON.parse(b);
}
const failures = new Map();
http
  .createServer(async (req, res) => {
    const send = (x, status = 200) =>
      res
        .writeHead(status, { "Content-Type": "application/json" })
        .end(JSON.stringify(x));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Cache-Control", "no-store");
    try {
      const u = new URL(req.url, "http://localhost"),
        path = u.pathname;
      if (!path.startsWith("/api/")) {
        const name = path === "/" ? "index.html" : path.slice(1);
        if (name === "index.html")
          return res
            .writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
            .end(
              readFileSync(join(root, name), "utf8").replace(
                "<head>",
                "<head><meta name=pulse-server>",
              ),
            );
        if (
          !/^[a-zA-Z0-9._-]+$/.test(name) ||
          !Object.hasOwn(types, extname(name))
        )
          return send(null, 404);
        return file(req, res, join(root, name), types[extname(name)]);
      }
      if (
        req.method === "POST" &&
        (req.headers["x-pulse"] !== "1" ||
          (req.headers.origin &&
            new URL(req.headers.origin).host !== req.headers.host))
      )
        return send(null, 403);
      const sid = req.headers.cookie?.match(/(?:^|; )pulse=([a-f0-9]+)/)?.[1],
        session = sessions.get(sid);
      if (path === "/api/login" && req.method === "POST") {
        const ip = req.socket.remoteAddress,
          tries = (failures.get(ip) || []).filter(
            (t) => t > Date.now() - 60000,
          );
        if (tries.length >= 8) return send(null, 429);
        const { name, password } = await body(req);
        if (
          typeof name !== "string" ||
          !Object.hasOwn(users, name) ||
          !users[name] ||
          !timingSafeEqual(hash(users[name]), hash(String(password)))
        ) {
          failures.set(ip, [...tries, Date.now()]);
          return send(null, 401);
        }
        const key = token();
        sessions.set(key, { name, expires: Date.now() + 86400000 });
        res.setHeader(
          "Set-Cookie",
          "pulse=" +
            key +
            "; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400" +
            (req.headers.origin?.startsWith("https:") ? "; Secure" : ""),
        );
        return send({ name });
      }
      if (!session || session.expires < Date.now()) return send(null, 401);
      if (path === "/api/logout" && req.method === "POST") {
        sessions.delete(sid);
        return send(true);
      }
      const dir = join(data, hash(session.name).toString("hex"));
      mkdirSync(dir, { recursive: true });
      const db = join(dir, "index.json"),
        load = () => (existsSync(db) ? JSON.parse(readFileSync(db)) : []),
        save = (rows) => {
          writeFileSync(db + ".tmp", JSON.stringify(rows));
          renameSync(db + ".tmp", db);
        };
      if (path === "/api/upload" && req.method === "POST") {
        const tmp = join(dir, token()),
          digest = createHash("sha256");
        try {
          let bytes = 0;
          await pipeline(
            req,
            async function* (input) {
              for await (const chunk of input) {
                if ((bytes += chunk.length) > 300000000) throw Error();
                digest.update(chunk);
                yield chunk;
              }
            },
            createWriteStream(tmp),
          );
          const id = digest.digest("hex"),
            { common: c, format: f } = await parseFile(tmp, { duration: true });
          if (!(f.duration > 0 && f.codec)) return send(null, 415);
          const art = selectCover(c.picture),
            cover =
              art &&
              ["image/jpeg", "image/png", "image/webp"].includes(art.format) &&
              art.data.length < 8000000
                ? art.format
                : null;
          if (cover) writeFileSync(tmp + ".pic", art.data);
          const rows = load(),
            old = rows.find((x) => x.key === id);
          if (old) return send(old);
          const mime = [
            "audio/mpeg",
            "audio/flac",
            "audio/mp4",
            "audio/ogg",
            "audio/wav",
            "audio/webm",
            "audio/aac",
          ].includes(req.headers["content-type"])
            ? req.headers["content-type"]
            : "application/octet-stream";
          const row = {
            key: id,
            title: c.title || u.searchParams.get("name") || id,
            artist: c.artist || "Без исполнителя",
            genre: c.genre?.[0] || "",
            album: c.album || "",
            bpm: c.bpm || 0,
            duration: f.duration,
            mime,
            cover,
          };
          renameSync(tmp, join(dir, id));
          if (cover) renameSync(tmp + ".pic", join(dir, id + ".pic"));
          save([row, ...rows]);
          return send(row);
        } finally {
          rmSync(tmp, { force: true });
          rmSync(tmp + ".pic", { force: true });
        }
      }
      const rows = load();
      if (path === "/api/library") {
        const q = (u.searchParams.get("q") || "").toLowerCase();
        return send({
          name: session.name,
          tracks: rows.filter((t) =>
            [t.title, t.artist, t.album, t.genre]
              .join(" ")
              .toLowerCase()
              .includes(q),
          ),
        });
      }
      if (path === "/api/sync") {
        const target = join(dir, "sync.json");
        if (req.method === "POST") {
          const state = await body(req);
          writeFileSync(target + ".tmp", JSON.stringify(state));
          renameSync(target + ".tmp", target);
        }
        return send(
          existsSync(target) ? JSON.parse(readFileSync(target)) : null,
        );
      }
      const row = rows.find((t) => t.key === path.split("/")[3]);
      if (row && path.startsWith("/api/audio/"))
        return file(req, res, join(dir, row.key), row.mime);
      if (row?.cover && path.startsWith("/api/art/"))
        return file(req, res, join(dir, row.key + ".pic"), row.cover);
      send(null, 404);
    } catch {
      if (!res.headersSent) send(null, 400);
      else res.destroy();
    }
  })
  .listen(+process.env.PORT || 8787, process.env.HOST || "127.0.0.1", () =>
    console.log("PULSE http://127.0.0.1:" + (process.env.PORT || 8787)),
  );
