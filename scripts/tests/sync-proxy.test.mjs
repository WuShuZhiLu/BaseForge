import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { curlDownload, curlJson, proxyUrl } from "../sync-release-assets.mjs";

function writeFakeCurl(dir) {
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin, { recursive: true });
  const script = path.join(bin, "curl");
  fs.writeFileSync(
    script,
    `#!/bin/sh
echo "$@" > "$FAKE_CURL_LOG"
if [ "\${FAKE_CURL_MODE:-json}" = "json" ]; then
  printf '%s' '{"tag_name":"v0.3.1","assets":[{"name":"asset.bin","size":5}]}'
  exit 0
fi
out=""
prev=""
for arg in "$@"; do
  if [ "$prev" = "--output" ]; then out="$arg"; fi
  prev="$arg"
done
[ -n "$out" ] || { echo "missing --output" >&2; exit 2; }
printf 'hello' > "$out"
`,
    { mode: 0o755 },
  );
  return bin;
}

test("proxyUrl 优先 HTTPS_PROXY，并兼容 ALL_PROXY", () => {
  const saved = {
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    https_proxy: process.env.https_proxy,
    HTTP_PROXY: process.env.HTTP_PROXY,
    http_proxy: process.env.http_proxy,
    ALL_PROXY: process.env.ALL_PROXY,
    all_proxy: process.env.all_proxy,
  };
  try {
    delete process.env.HTTPS_PROXY;
    delete process.env.https_proxy;
    delete process.env.HTTP_PROXY;
    delete process.env.http_proxy;
    delete process.env.ALL_PROXY;
    delete process.env.all_proxy;
    assert.equal(proxyUrl(), "");

    process.env.ALL_PROXY = "http://all.example:1080";
    assert.equal(proxyUrl(), "http://all.example:1080");

    process.env.HTTPS_PROXY = "http://proxy.example:12334";
    assert.equal(proxyUrl(), "http://proxy.example:12334");
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("curlJson / curlDownload 把代理和 token 传给 curl", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "baseforge-proxy-"));
  const bin = writeFakeCurl(dir);
  const log = path.join(dir, "curl.log");
  const target = path.join(dir, "asset.bin");
  const saved = {
    PATH: process.env.PATH,
    HTTPS_PROXY: process.env.HTTPS_PROXY,
    HTTP_PROXY: process.env.HTTP_PROXY,
    ALL_PROXY: process.env.ALL_PROXY,
    FAKE_CURL_LOG: process.env.FAKE_CURL_LOG,
    FAKE_CURL_MODE: process.env.FAKE_CURL_MODE,
  };

  try {
    process.env.PATH = `${bin}:${process.env.PATH}`;
    process.env.HTTPS_PROXY = "http://192.168.3.110:12334";
    process.env.FAKE_CURL_LOG = log;
    process.env.FAKE_CURL_MODE = "json";

    const release = curlJson("https://api.github.com/repos/o/r/releases/tags/v0.3.1", "test-token");
    assert.equal(release.tag_name, "v0.3.1");
    const jsonArgs = fs.readFileSync(log, "utf8");
    assert.match(jsonArgs, /--proxy http:\/\/192\.168\.3\.110:12334/);
    assert.match(jsonArgs, /Authorization: Bearer test-token/);

    process.env.FAKE_CURL_MODE = "download";
    curlDownload("https://api.github.com/repos/o/r/releases/assets/1", "test-token", target);
    assert.equal(fs.readFileSync(target, "utf8"), "hello");
    const downloadArgs = fs.readFileSync(log, "utf8");
    assert.match(downloadArgs, /--proxy http:\/\/192\.168\.3\.110:12334/);
    assert.match(downloadArgs, /--output /);
    assert.match(downloadArgs, /Authorization: Bearer test-token/);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
