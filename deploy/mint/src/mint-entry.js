// Device PO token minter. Runs only on the mint origin,
// inside a sandboxed cross-origin iframe embedded by the
// app, because BotGuard's interpreter needs the unsafe-eval
// the app origin's CSP must never allow. The relaxed CSP
// for this origin lives in static/_headers; nothing here
// may be served from the app origin.
//
// Protocol (origin-checked both ways): this frame posts
// neonpolis-mint-ready to the app origin, the app posts
// {type: "neonpolis-mint", version: 1, id, videoId,
// visitorData}, and this frame answers neonpolis-minted
// with the same id plus a visitor-bound player token and a
// video-bound streaming token, or neonpolis-mint-error with
// a generic code. Error detail is never sent: it can carry
// upstream URLs, and the app only needs "fall back".
// Tokens are never logged, stored, or put in a URL.
import { BotGuardClient, getChallenge } from 'bgutils-js/botguard';
import { WebPoMinter } from 'bgutils-js/webpo';
import { buildURL, getHeaders } from 'bgutils-js/utils';

// The only origin allowed to embed and drive this minter.
// Must match frame-ancestors in static/_headers.
const APP_ORIGIN = 'https://neonpolis.yuri.foundation';

// BotGuard request key for the web client, as used by
// bgutils-js consumers generally. Not a secret.
const REQUEST_KEY = 'O43z0dpjhgX20SCx4KAo';

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{6,20}$/;

// The integrity token behind the minter is cached for the
// life of the frame, so only the first mint pays the
// challenge round trip. A failed mint drops the cache: an
// expired integrity token is the common cause, and the
// retry below recreates it once before giving up.
let minterPromise = null;

async function createMinter() {
  const challenge = await getChallenge({
    fetchFunction: fetch,
    requestKey: REQUEST_KEY,
  });
  const interpreter =
    challenge.interpreterJavascript
      ?.privateDoNotAccessOrElseSafeScriptWrappedValue;
  if (interpreter) new Function(interpreter)();
  const client = await BotGuardClient.create({
    program: challenge.program,
    globalName: challenge.globalName,
    globalObject: globalThis,
  });
  const webPoSignalOutput = [];
  const botguardResponse = await client.snapshot({ webPoSignalOutput });
  const res = await fetch(buildURL('GenerateIT', true), {
    method: 'POST',
    headers: getHeaders(),
    body: JSON.stringify([REQUEST_KEY, botguardResponse]),
  });
  if (!res.ok) throw new Error('GenerateIT HTTP ' + res.status);
  const [
    integrityToken,
    estimatedTtlSecs,
    mintRefreshThreshold,
    websafeFallbackToken,
  ] = await res.json();
  return WebPoMinter.create(
    {
      integrityToken,
      estimatedTtlSecs,
      mintRefreshThreshold,
      websafeFallbackToken,
    },
    webPoSignalOutput,
  );
}

async function mintOnce(videoId, visitorData) {
  minterPromise ??= createMinter();
  const minter = await minterPromise;
  const [playerToken, streamingToken] = await Promise.all([
    minter.mintAsWebsafeString(visitorData),
    minter.mintAsWebsafeString(videoId),
  ]);
  return { playerToken, streamingToken };
}

async function mint(videoId, visitorData) {
  try {
    return await mintOnce(videoId, visitorData);
  } catch {
    // Drop the cached minter and retry once with a fresh
    // integrity token before reporting failure.
    minterPromise = null;
    try {
      return await mintOnce(videoId, visitorData);
    } catch {
      minterPromise = null;
      throw new Error('mint failed');
    }
  }
}

// Mints are serialized: the app already sends one at a
// time, but a second embedder message must not race
// BotGuard snapshots against the shared minter cache.
let queue = Promise.resolve();

window.addEventListener('message', (event) => {
  if (event.origin !== APP_ORIGIN) return;
  if (event.source !== window.parent) return;
  const data = event.data;
  if (!data || typeof data !== 'object') return;
  if (data.type !== 'neonpolis-mint' || data.version !== 1) return;
  const { id, videoId, visitorData } = data;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return;
  const reply = (message) => event.source.postMessage(message, APP_ORIGIN);
  if (
    typeof videoId !== 'string' ||
    !VIDEO_ID_RE.test(videoId) ||
    typeof visitorData !== 'string' ||
    visitorData.length === 0 ||
    visitorData.length > 2048
  ) {
    reply({ type: 'neonpolis-mint-error', version: 1, id, code: 'bad-request' });
    return;
  }
  queue = queue.then(async () => {
    try {
      const { playerToken, streamingToken } = await mint(videoId, visitorData);
      reply({
        type: 'neonpolis-minted',
        version: 1,
        id,
        playerToken,
        streamingToken,
      });
    } catch {
      reply({ type: 'neonpolis-mint-error', version: 1, id, code: 'mint-failed' });
    }
  });
});

window.parent.postMessage(
  { type: 'neonpolis-mint-ready', version: 1 },
  APP_ORIGIN,
);
