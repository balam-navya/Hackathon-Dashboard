const config = require('../config/env');
const { AppError } = require('../utils/responseUtils');

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createTrafficGuard(options = {}) {
  let activeCount = 0;
  const queue = [];

  function getLimits() {
    return {
      maxConcurrent: Math.max(
        1,
        Number(options.maxConcurrent ?? config.trafficGuard?.maxConcurrentRequests) || 4
      ),
      queueDelayMs: Math.max(
        0,
        Number(options.queueDelayMs ?? config.trafficGuard?.queueDelayMs) || 250
      ),
      maxQueueLength: Math.max(
        10,
        Number(options.maxQueueLength ?? config.trafficGuard?.maxQueueLength) || 60
      )
    };
  }

  function drainNext() {
    const { maxConcurrent } = getLimits();
    if (activeCount < maxConcurrent && queue.length > 0) {
      const next = queue.shift();
      activeCount += 1;
      next.resolve();
    }
  }

  async function middleware(req, res, next) {
    if (req.path === '/health' || req.method === 'OPTIONS') {
      return next();
    }

    const { maxConcurrent, queueDelayMs, maxQueueLength } = getLimits();
    let acquired = false;

    if (activeCount < maxConcurrent) {
      activeCount += 1;
      acquired = true;
    } else {
      if (queue.length >= maxQueueLength) {
        return next(
          new AppError(
            'Server is experiencing high traffic. Please retry in a few seconds.',
            503,
            'SERVER_BUSY'
          )
        );
      }

      const position = queue.length + 1;
      await new Promise((resolve) => {
        queue.push({ resolve });
      });
      acquired = true;

      if (queueDelayMs > 0) {
        await sleep(Math.min(position * queueDelayMs, 2000));
      }
    }

    let released = false;
    const release = () => {
      if (released || !acquired) return;
      released = true;
      activeCount = Math.max(0, activeCount - 1);
      drainNext();
    };

    res.on('finish', release);
    res.on('close', release);
    return next();
  }

  middleware.getStats = () => ({
    activeCount,
    queuedCount: queue.length
  });

  return middleware;
}

const defaultTrafficGuard = createTrafficGuard();

module.exports = {
  createTrafficGuard,
  trafficGuardMiddleware: defaultTrafficGuard
};
