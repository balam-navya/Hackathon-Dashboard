const config = require('../config/env');
const mongoDataStore = require('./mongoDataStore');

function createDataStore() {
  if (config.dataSource !== 'mongodb') {
    throw new Error(
      `Unsupported DATA_SOURCE="${config.dataSource}". Only "mongodb" database mode is enabled.`
    );
  }
  return mongoDataStore;
}

module.exports = createDataStore();
module.exports.MongoDataStore = mongoDataStore.MongoDataStore;
