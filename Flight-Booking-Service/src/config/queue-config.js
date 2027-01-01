const amqplib = require("amqplib");
const { AMQP_URL } = require("./server-config");
let channel, connection;

async function connectQueue() {
  if (connection && channel) return true;
  let active;
  function disconnected() {
    if (connection !== active) return;
    connection = undefined;
    channel = undefined;
  }
  try {
    active = await amqplib.connect(AMQP_URL);
    connection = active;
    active.on("close", disconnected);
    active.on("error", () => {
      disconnected();
      console.error("RabbitMQ publisher connection error");
    });
    const publisher = await active.createConfirmChannel();
    publisher.on("error", () => {
      disconnected();
      console.error("RabbitMQ publisher channel error");
    });
    publisher.on("close", () => {
      disconnected();
      void active.close().catch(() => {});
    });
    await publisher.assertQueue("noti-queue", { durable: true });
    if (connection !== active) return false;
    channel = publisher;
    return true;
  } catch {
    disconnected();
    if (active) await active.close().catch(() => {});
    console.error("RabbitMQ publisher unavailable");
    return false;
  }
}

async function sendData(data, eventId) {
  if (!channel) throw new Error("RabbitMQ publisher is not connected");
  channel.sendToQueue("noti-queue", Buffer.from(JSON.stringify(data)), {
    persistent: true,
    contentType: "application/json",
    messageId: eventId,
  });
  await channel.waitForConfirms();
}

module.exports = {
  connectQueue,
  isReady: () => Boolean(connection && channel),
  sendData,
};
