const { Queue } = require("../config");
const { NotificationOutbox } = require("../models");
let dispatching = false;

async function dispatchPendingNotifications() {
  if (dispatching) return 0;
  dispatching = true;
  try {
  await Queue.connectQueue();
  const pending = await NotificationOutbox.findAll({
    where: { status: "pending" },
    order: [["createdAt", "ASC"]],
    limit: 25,
  });
  let delivered = 0;
  for (const event of pending) {
    try {
      await Queue.sendData(event.payload, event.eventId);
      await event.update({
        status: "delivered",
        attempts: event.attempts + 1,
        deliveredAt: new Date(),
      });
      delivered += 1;
    } catch (error) {
      await event.update({ attempts: event.attempts + 1 });
      console.warn(`Notification outbox delivery deferred for booking ${event.bookingId} (${error.code || "BROKER_UNAVAILABLE"})`);
    }
  }
  return delivered;
  } finally {
    dispatching = false;
  }
}

module.exports = { dispatchPendingNotifications };
