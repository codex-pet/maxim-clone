const dns = require('dns');
const mongoose = require('mongoose');
require('dotenv').config();

let connectPromise = null;

/**
 * Initializes the MongoDB connection via Mongoose
 */
const initDb = async () => {
  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  if (connectPromise) {
    return connectPromise;
  }

  connectPromise = (async () => {
    try {
      const conn = await mongoose.connect(process.env.MONGO_URI, {
        serverSelectionTimeoutMS: 10000,
      });

      console.log(`Successfully connected to MongoDB: ${conn.connection.host}`);
      console.log(`Using Database: ${conn.connection.name}`);
      return conn;
    } catch (err) {
      // Fallback to public DNS if local/ISP DNS fails SRV lookup or cached an old NXDOMAIN
      if (err.message && err.message.includes('querySrv')) {
        try {
          dns.setServers(['8.8.8.8', '1.1.1.1']);
          const conn = await mongoose.connect(process.env.MONGO_URI, {
            serverSelectionTimeoutMS: 10000,
          });
          console.log(`Successfully connected to MongoDB (via fallback DNS): ${conn.connection.host}`);
          console.log(`Using Database: ${conn.connection.name}`);
          return conn;
        } catch (retryErr) {
          console.error('Error connecting to MongoDB (fallback DNS):', retryErr.message);
        }
      } else {
        console.error('Error connecting to MongoDB:', err.message);
      }

      console.log('Server running without DB connection. Reconnect manually later.');
      return null;
    } finally {
      connectPromise = null;
    }
  })();

  return connectPromise;
};

module.exports = {
  initDb,
  mongoose
};
