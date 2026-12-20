const mongoose = require("mongoose");

const connectDB = async () => {
  try {
    const conn = await mongoose.connect(process.env.MONGO_URI);
    console.log(`MongoDB connected: ${conn.connection.host}`);
    // Unique indexes block duplicates, so build them before requests arrive.
    await Promise.all(
      Object.values(mongoose.models).map((m) =>
        m.init().catch((err) => console.error(`Index build failed for ${m.modelName}: ${err.message}`))
      )
    );
  } catch (err) {
    console.error(`MongoDB connection error: ${err.message}`);
    process.exit(1);
  }
};

module.exports = connectDB;
