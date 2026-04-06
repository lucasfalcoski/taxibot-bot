const axios = require('axios');

const BASE_URL = process.env.EVOLUTION_API_URL;
const API_KEY = process.env.EVOLUTION_API_KEY;

const api = axios.create({
  baseURL: BASE_URL,
  headers: { apikey: API_KEY, 'Content-Type': 'application/json' }
});

async function sendText(instance, to, text) {
  try {
    await api.post(`/message/sendText/${instance}`, {
      number: to,
      text
    });
  } catch (err) {
    console.error(`[sendText] Erro ao enviar para ${to}:`, err.response?.data || err.message);
  }
}

async function sendList(instance, to, title, description, buttonText, sections) {
  try {
    await api.post(`/message/sendList/${instance}`, {
      number: to,
      title,
      description,
      buttonText,
      sections
    });
  } catch (err) {
    console.error(`[sendList] Erro:`, err.response?.data || err.message);
    // Fallback para texto simples
    const linhas = sections.flatMap(s => s.rows.map((r, i) => `${i + 1}. ${r.title}`));
    await sendText(instance, to, `${title}\n\n${description}\n\n${linhas.join('\n')}\n\nResponda com o número da opção.`);
  }
}

async function setWebhook(instance, url) {
  try {
    await api.post(`/webhook/set/${instance}`, {
      url,
      byEvents: false,
      base64: false,
      events: ['MESSAGES_UPSERT']
    });
    console.log(`[webhook] Configurado para instância ${instance}: ${url}`);
  } catch (err) {
    console.error(`[webhook] Erro:`, err.response?.data || err.message);
  }
}

module.exports = { sendText, sendList, setWebhook };
