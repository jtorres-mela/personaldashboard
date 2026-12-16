const path = require('path');

process.env.DASHBOARD_DB_PATH = path.resolve(__dirname, '..', 'data.db');

require('../server');
