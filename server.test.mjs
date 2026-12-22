import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
test(
  "PULSE: авторизация, загрузка, поиск, диапазоны, синхронизация и изоляция",
  { timeout: 15000 },
  async (t) => {
    const dir = mkdtempSync(join(tmpdir(), "pulse-")),
      password = randomUUID();
    const child = spawn(process.execPath, ["server.mjs"], {
      cwd: new URL(".", import.meta.url),
      env: {
        ...process.env,
        PULSE_DATA: dir,
        PORT: "18794",
        HOST: "127.0.0.1",
        PULSE_USERS: JSON.stringify({ a: password, b: password }),
      },
    });
    t.after(() => {
      child.kill();
      rmSync(dir, { recursive: true, force: true });
    });
    await once(child.stdout, "data");
    const call = (path, cookie = "", body, headers = {}) =>
      fetch("http://127.0.0.1:18794/api/" + path, {
        method: body ? "POST" : "GET",
        headers: { cookie, "X-Pulse": "1", ...headers },
        body,
      });
    const login = async (name) =>
      (await call("login", "", JSON.stringify({ name, password }))).headers
        .get("set-cookie")
        .split(";")[0];
    assert.equal((await call("library")).status, 401);
    const a = await login("a"),
      b = await login("b");
    const wav = Buffer.alloc(16044);
    wav.write("RIFF");
    wav.writeUInt32LE(16036, 4);
    wav.write("WAVEfmt ", 8);
    wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20);
    wav.writeUInt16LE(1, 22);
    wav.writeUInt32LE(8000, 24);
    wav.writeUInt32LE(16000, 28);
    wav.writeUInt16LE(2, 32);
    wav.writeUInt16LE(16, 34);
    wav.write("data", 36);
    wav.writeUInt32LE(16000, 40);
    const upload = async () =>
      (
        await call("upload?name=audio", a, wav, { "Content-Type": "audio/wav" })
      ).json();
    const track = await upload();
    assert.equal(track.duration, 1);
    assert.equal((await upload()).key, track.key);
    assert.equal(
      (await (await call("library?q=aud", a)).json()).tracks.length,
      1,
    );
    const path = "audio/" + track.key;
    const data = await call(path, a, undefined, { Range: "bytes=4-9" });
    assert.equal(data.status, 206);
    assert.deepEqual(
      Buffer.from(await data.arrayBuffer()),
      wav.subarray(4, 10),
    );
    assert.equal((await call(path, b)).status, 404);
    await call("sync", a, JSON.stringify({ likes: [track.key] }));
    assert.equal((await (await call("sync", a)).json()).likes[0], track.key);
    assert.equal(await (await call("sync", b)).json(), null);
    await call("logout", a, "{}");
    assert.equal((await call(path, a)).status, 401);
  },
);
