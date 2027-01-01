"use strict";

function registerHealth(app, sequelize, brokerReady = () => true, timeoutMs = 2500) {
  // Share a slow database check instead of queuing more pool acquisitions.
  let pending;
  app.get("/health/live", (_req, res) => res.json({ live: true }));
  app.get("/health/ready", async (_req, res) => {
    let timer;
    let ready = false;
    try {
      pending ??= Promise.resolve()
        .then(() => sequelize.authenticate({ logging: false }))
        .then(() => true, () => false)
        .finally(() => { pending = undefined; });
      const connected = await Promise.race([
        pending,
        new Promise(resolve => { timer = setTimeout(() => resolve(false), timeoutMs); }),
      ]);
      ready = connected && brokerReady() === true;
    } catch {
      ready = false;
    } finally {
      clearTimeout(timer);
    }
    return res.status(ready ? 200 : 503).json({ ready });
  });
}

module.exports = { registerHealth };
