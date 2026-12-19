// Starts the real API against a throw-away database for HTTP-level tests.
// Run with: TEST_MONGO_URI=mongodb://127.0.0.1:27017/expense-test npm test
const { spawn } = require("node:child_process");
const net = require("node:net");
const path = require("node:path");
const mongoose = require("mongoose");

const URI = process.env.TEST_MONGO_URI;
const skip = URI ? false : "set TEST_MONGO_URI to run the API tests";

const freePort = () =>
  new Promise((resolve) => {
    const s = net.createServer().listen(0, () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });

const startApi = async (name) => {
  const db = new URL(URI);
  db.pathname = `/api-test-${name}-${process.pid}`;
  const port = await freePort();
  const child = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, "../.."),
    env: { ...process.env, MONGO_URI: db.href, JWT_SECRET: "test-only-secret", PORT: String(port) },
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${port}/api`;
  const conn = await mongoose.createConnection(db.href).asPromise();

  for (let i = 0; ; i += 1) {
    try {
      if ((await fetch(`${base}/health`)).ok) break;
    } catch {
      if (i > 600) throw new Error("API did not start");
    }
    await new Promise((r) => setTimeout(r, 100));
  }

  const call = async (method, url, { token, body } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const type = res.headers.get("content-type") || "";
    const data = type.includes("json") ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, type, data };
  };

  let n = 0;
  const newUser = async () => {
    n += 1;
    const { data } = await call("POST", "/auth/register", {
      body: { name: `User ${n}`, email: `user${n}@example.test`, password: "test-pass-123" },
    });
    return data;
  };

  const newCategory = async (user, catName = "Food", type = "expense") => {
    const { data } = await call("POST", "/categories", { token: user.token, body: { name: catName, type } });
    return data;
  };

  const stop = async () => {
    child.kill();
    await conn.dropDatabase();
    await conn.close();
  };

  return { base, port, call, newUser, newCategory, stop };
};

// For work the server does after it has already replied (alerts, audit entries).
const eventually = async (fn, check) => {
  let value;
  for (let i = 0; i < 200; i += 1) {
    value = await fn();
    if (check(value)) return value;
    await new Promise((r) => setTimeout(r, 50));
  }
  return value;
};

const today = () => new Date().toISOString().slice(0, 10);

module.exports = { startApi, eventually, skip, today };
