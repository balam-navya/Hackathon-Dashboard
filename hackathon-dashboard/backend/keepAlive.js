const INITIAL_DELAY_MS = 30 * 1000;
const INTERVAL_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 20 * 1000;
const RETRY_DELAY_MS = 30 * 1000;
const MAX_ATTEMPTS = 3;

let started = false;

async function runPingCycle(healthUrl, attempt = 1) {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    let res;
    try {
      res = await fetch(healthUrl, {
        method: 'GET',
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeoutId);
    }

    if (res.status === 200) {
      console.log(`[keep-alive] 200 at ${new Date().toISOString()}`);
      return;
    }

    throw new Error(`HTTP ${res.status}`);
  } catch (err) {
    const message =
      err?.name === 'AbortError'
        ? `Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s`
        : err?.message || String(err);
    console.error(`[keep-alive] failed (attempt ${attempt}): ${message}`);

    if (attempt < MAX_ATTEMPTS) {
      try {
        const retryTimer = setTimeout(() => {
          runPingCycle(healthUrl, attempt + 1);
        }, RETRY_DELAY_MS);
        if (typeof retryTimer.unref === 'function') {
          retryTimer.unref();
        }
      } catch (retryErr) {
        console.error(
          `[keep-alive] failed (attempt ${attempt + 1}): ${retryErr?.message || String(retryErr)}`
        );
      }
    }
  }
}

function keepAlive() {
  try {
    if (!process.env.RENDER) return;
    if (started) return;
    started = true;

    const baseUrl = String(
      process.env.RENDER_EXTERNAL_URL || 'https://hackathon-dashboard-backend-0um8.onrender.com'
    )
      .trim()
      .replace(/\/+$/, '');
    const healthUrl = `${baseUrl}/health`;

    const initialTimer = setTimeout(() => {
      runPingCycle(healthUrl);
      const intervalTimer = setInterval(() => {
        runPingCycle(healthUrl);
      }, INTERVAL_MS);
      if (typeof intervalTimer.unref === 'function') {
        intervalTimer.unref();
      }
    }, INITIAL_DELAY_MS);

    if (typeof initialTimer.unref === 'function') {
      initialTimer.unref();
    }

    console.log('[keep-alive] started — pinging every 5 min');
  } catch (err) {
    console.error(`[keep-alive] failed (attempt 0): ${err?.message || String(err)}`);
  }
}

module.exports = {
  keepAlive
};
