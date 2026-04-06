require('dotenv').config();
const express = require('express');
const { setWebhook } = require('./evolution');
const { handleCliente } = require('./handlers/cliente');
const { handleMotorista } = require('./handlers/motorista');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

// ── Health check ─────────────────────────────────────────────────────────────
app.get('/', (req, res) => {
  res.json({ status: 'ok', service: 'TaxiBot WhatsApp', version: '1.0.0' });
});

// ── Webhook Cliente ───────────────────────────────────────────────────────────
app.post('/webhook/cliente', async (req, res) => {
  res.sendStatus(200); // Responde rápido pro Evolution não reenviar

  try {
    const body = req.body;
    if (!isValidMessage(body)) return;

    const phone = extractPhone(body);
    const text = extractText(body);
    if (!phone || !text) return;

    console.log(`[cliente] ${phone}: ${text}`);
    await handleCliente(phone, text);
  } catch (err) {
    console.error('[webhook/cliente] Erro:', err.message);
  }
});

// ── Webhook Motorista ─────────────────────────────────────────────────────────
app.post('/webhook/motorista', async (req, res) => {
  res.sendStatus(200);

  try {
    const body = req.body;
    if (!isValidMessage(body)) return;

    const phone = extractPhone(body);
    const text = extractText(body);
    if (!phone || !text) return;

    console.log(`[motorista] ${phone}: ${text}`);
    await handleMotorista(phone, text);
  } catch (err) {
    console.error('[webhook/motorista] Erro:', err.message);
  }
});

// ── Helpers ───────────────────────────────────────────────────────────────────
function isValidMessage(body) {
  // Ignora mensagens do próprio bot, grupos, status
  if (!body?.data?.key) return false;
  if (body.data.key.fromMe) return false;
  if (body.data.key.remoteJid?.includes('@g.us')) return false; // grupos
  if (body.event !== 'messages.upsert') return false;
  return true;
}

function extractPhone(body) {
  const jid = body?.data?.key?.remoteJid;
  if (!jid) return null;
  return jid.replace('@s.whatsapp.net', '').replace(/\D/g, '');
}

function extractText(body) {
  const msg = body?.data?.message;
  if (!msg) return null;
  return (
    msg.conversation ||
    msg.extendedTextMessage?.text ||
    msg.listResponseMessage?.singleSelectReply?.selectedRowId ||
    null
  );
}

// ── Start ─────────────────────────────────────────────────────────────────────
app.listen(PORT, async () => {
  console.log(`TaxiBot rodando na porta ${PORT}`);

  // Configura webhooks automaticamente se URL pública estiver definida
  const PUBLIC_URL = process.env.PUBLIC_URL;
  if (PUBLIC_URL) {
    await setWebhook(process.env.INSTANCE_CLIENTE, `${PUBLIC_URL}/webhook/cliente`);
    await setWebhook(process.env.INSTANCE_MOTORISTA, `${PUBLIC_URL}/webhook/motorista`);
  } else {
    console.warn('[webhook] PUBLIC_URL não definida — configure os webhooks manualmente.');
  }
});
