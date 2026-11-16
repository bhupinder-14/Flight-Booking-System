const amqplib = require("amqplib");

let channel, connection;

async function connectQueue() {
  try {
    if (connection && channel) return true;
    connection = await amqplib.connect("amqp://localhost?frameMax=8192");
    // connection = await amqplib.connect("amqp://rabbitmq");
    channel = await connection.createConfirmChannel();

    await channel.assertQueue("noti-queue", { durable: true });
    channel.on("close", () => {
      channel = undefined;
      connection = undefined;
    });
    connection.on("close", () => {
      connection = undefined;
      channel = undefined;
    });
    connection.on("error", (error) => {
      console.error(`RabbitMQ publisher connection error (${error.code || "UNKNOWN"})`);
    });
    return true;
  } catch (error) {
    connection = undefined;
    channel = undefined;
    console.error(`RabbitMQ publisher unavailable (${error.code || "UNKNOWN"})`);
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
  sendData,
};
