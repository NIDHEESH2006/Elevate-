// Server-side data, saved in data.json (never commit this file).
const fs = require('fs');
const path = require('path');
const FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');

const data = fs.existsSync(FILE)
  ? JSON.parse(fs.readFileSync(FILE, 'utf8'))
  : { users: [], quota: {}, limit: 4 };

const save = () => fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
const today = () => new Date().toDateString();
const used = id => data.quota[id]?.day === today() ? data.quota[id].count : 0;
function addUse(id, n) {
  data.quota[id] = { day: today(), count: Math.max(0, used(id) + n) };
  save();
}

module.exports = { data, save, used, addUse };
