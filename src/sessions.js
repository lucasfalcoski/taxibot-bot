// Sessões em memória: { [phone]: { step, data, updatedAt } }
const sessions = {};

const TTL_MS = 30 * 60 * 1000; // 30 minutos de inatividade

function get(phone) {
  const s = sessions[phone];
  if (!s) return null;
  if (Date.now() - s.updatedAt > TTL_MS) {
    delete sessions[phone];
    return null;
  }
  return s;
}

function set(phone, step, data = {}) {
  sessions[phone] = { step, data, updatedAt: Date.now() };
}

function clear(phone) {
  delete sessions[phone];
}

function update(phone, data) {
  if (sessions[phone]) {
    sessions[phone].data = { ...sessions[phone].data, ...data };
    sessions[phone].updatedAt = Date.now();
  }
}

// Limpeza periódica a cada 10 min
setInterval(() => {
  const now = Date.now();
  Object.keys(sessions).forEach(phone => {
    if (now - sessions[phone].updatedAt > TTL_MS) {
      delete sessions[phone];
    }
  });
}, 10 * 60 * 1000);

module.exports = { get, set, clear, update };
