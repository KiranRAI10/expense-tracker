// Pushes "something changed" events to every household member over the existing
// socket.io setup. socket.js already puts each user in a `user:<id>` room, so
// no change to socket.js is needed. Failures here must never break a request.
const { getIO } = require("../socket");

const notifyHousehold = (household, event) => {
  try {
    const io = getIO();
    const payload = { householdId: String(household._id), at: Date.now(), ...event };
    (household.members || []).forEach((m) => {
      io.to(`user:${m.user?._id || m.user}`).emit("household:update", payload);
    });
  } catch (err) {
    // socket not initialised (e.g. in tests) – ignore
  }
};

module.exports = { notifyHousehold };
