const config = require('./env');

const storageConfig = {
  mode: config.dataSource
};

module.exports = storageConfig;
