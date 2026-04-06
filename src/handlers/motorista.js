const supabase = require('../supabase');
const { sendText } = require('../evolution');
const sessions = require('../sessions');

const INSTANCE = process.env.INSTANCE_MOTORISTA;
const INSTANCE_CLIENTE = process.env.INSTANCE_CLIENTE;

async function handleMotorista(phone, message) {
  const text = (message || '').trim();
  const upper = text.toUpperCase();

  // Busca motorista pelo número
  const { data: motorista } = await supabase
    .from('motoristas')
    .select('id, nome, ativo')
    .eq('whatsapp', phone)
    .maybeSingle();

  if (!motorista) {
    await sendText(INSTANCE, phone, '❌ Número não cadastrado como motorista.\n\nFale com a Telmo Transfer: (11) 97220-7676');
    return;
  }

  if (!motorista.ativo) {
    await sendText(INSTANCE, phone, '❌ Seu cadastro está inativo. Entre em contato com a Telmo Transfer.');
    return;
  }

  // ── ACEITAR ───────────────────────────────────────────────────────────────
  if (upper.startsWith('ACEITAR ')) {
    const codigo = parseInt(upper.replace('ACEITAR ', '').trim());
    if (isNaN(codigo)) {
      await sendText(INSTANCE, phone, 'Formato inválido. Use: ACEITAR 1042');
      return;
    }

    const { data: corrida } = await supabase
      .from('corridas')
      .select('id, codigo, status, origem, destino, tipo, qtd_passageiros, descricao_carga, solicitante_whatsapp, operacao_id')
      .eq('codigo', codigo)
      .maybeSingle();

    if (!corrida) {
      await sendText(INSTANCE, phone, `❌ Corrida #${codigo} não encontrada.`);
      return;
    }

    if (corrida.status !== 'aguardando_motorista') {
      await sendText(INSTANCE, phone, `⚠️ Corrida #${codigo} não está mais disponível (status: ${corrida.status}).`);
      return;
    }

    // Atribui motorista
    const { error } = await supabase
      .from('corridas')
      .update({
        motorista_id: motorista.id,
        status: 'motorista_atribuido',
        atribuido_em: new Date().toISOString()
      })
      .eq('id', corrida.id)
      .eq('status', 'aguardando_motorista');

    if (error) {
      await sendText(INSTANCE, phone, `❌ Erro ao aceitar corrida. Tente novamente.`);
      return;
    }

    await sendText(INSTANCE, phone,
      `✅ *Corrida #${codigo} aceita!*\n\n` +
      `📍 Origem: ${corrida.origem}\n` +
      `🏁 Destino: ${corrida.destino}\n\n` +
      `Quando chegar na origem e iniciar, envie:\n*INICIAR ${codigo}*`
    );

    // Avisa o solicitante
    if (corrida.solicitante_whatsapp) {
      await sendText(INSTANCE_CLIENTE, corrida.solicitante_whatsapp,
        `🚗 *Motorista a caminho!*\n\nSua corrida #${codigo} foi aceita por *${motorista.nome}*.\n\nEle está se deslocando até você.`
      );
    }
    return;
  }

  // ── RECUSAR ───────────────────────────────────────────────────────────────
  if (upper.startsWith('RECUSAR ')) {
    const codigo = parseInt(upper.replace('RECUSAR ', '').trim());
    if (isNaN(codigo)) {
      await sendText(INSTANCE, phone, 'Formato inválido. Use: RECUSAR 1042');
      return;
    }

    const { data: corrida } = await supabase
      .from('corridas')
      .select('id, codigo, status')
      .eq('codigo', codigo)
      .maybeSingle();

    if (!corrida || corrida.status !== 'aguardando_motorista') {
      await sendText(INSTANCE, phone, `⚠️ Corrida #${codigo} não disponível para recusa.`);
      return;
    }

    await supabase.from('recusas_corrida').insert({
      corrida_id: corrida.id,
      motorista_id: motorista.id,
      motivo: 'Recusado via bot'
    });

    await sendText(INSTANCE, phone, `Ok, corrida #${codigo} recusada.`);
    return;
  }

  // ── INICIAR ───────────────────────────────────────────────────────────────
  if (upper.startsWith('INICIAR ')) {
    const codigo = parseInt(upper.replace('INICIAR ', '').trim());
    if (isNaN(codigo)) {
      await sendText(INSTANCE, phone, 'Formato inválido. Use: INICIAR 1042');
      return;
    }

    const { data: corrida } = await supabase
      .from('corridas')
      .select('id, codigo, status, tipo, qtd_passageiros, solicitante_whatsapp')
      .eq('codigo', codigo)
      .eq('motorista_id', motorista.id)
      .maybeSingle();

    if (!corrida) {
      await sendText(INSTANCE, phone, `❌ Corrida #${codigo} não encontrada ou não está atribuída a você.`);
      return;
    }

    if (corrida.status !== 'motorista_atribuido') {
      await sendText(INSTANCE, phone, `⚠️ Corrida #${codigo} não pode ser iniciada (status: ${corrida.status}).`);
      return;
    }

    // Tipo mercadoria — confirma coleta
    if (corrida.tipo === 'mercadoria') {
      await supabase.from('corridas').update({
        status: 'em_andamento',
        iniciado_em: new Date().toISOString(),
        coleta_confirmada: true
      }).eq('id', corrida.id);

      await sendText(INSTANCE, phone,
        `✅ *Corrida #${codigo} iniciada!*\n\nColeta confirmada. Boa viagem!\n\nQuando entregar, envie:\n*CONCLUIR ${codigo}*`
      );

      if (corrida.solicitante_whatsapp) {
        await sendText(INSTANCE_CLIENTE, corrida.solicitante_whatsapp,
          `🚚 *Coleta confirmada!*\n\nSua corrida #${codigo} está em andamento. A mercadoria foi coletada por *${motorista.nome}*.`
        );
      }
      return;
    }

    // Tipo quantidade_apenas — coleta nomes agora
    if (corrida.tipo === 'quantidade_apenas') {
      sessions.set(phone, 'coletar_nomes', {
        corrida_id: corrida.id,
        codigo: corrida.codigo,
        qtd: corrida.qtd_passageiros || 1,
        nomes: [],
        atual: 1,
        solicitante_whatsapp: corrida.solicitante_whatsapp
      });
      await sendText(INSTANCE, phone,
        `👤 Antes de iniciar, informe o nome do passageiro 1 de ${corrida.qtd_passageiros}:`
      );
      return;
    }

    // Tipo passageiros_nomeados — inicia direto
    await supabase.from('corridas').update({
      status: 'em_andamento',
      iniciado_em: new Date().toISOString()
    }).eq('id', corrida.id);

    await sendText(INSTANCE, phone,
      `✅ *Corrida #${codigo} iniciada!*\n\nBoa viagem!\n\nQuando chegar ao destino, envie:\n*CONCLUIR ${codigo}*`
    );

    if (corrida.solicitante_whatsapp) {
      await sendText(INSTANCE_CLIENTE, corrida.solicitante_whatsapp,
        `🚗 *Corrida iniciada!*\n\nSua corrida #${codigo} está em andamento com *${motorista.nome}*.`
      );
    }
    return;
  }

  // ── COLETA DE NOMES (quantidade_apenas) ───────────────────────────────────
  const session = sessions.get(phone);
  if (session?.step === 'coletar_nomes') {
    const data = session.data;
    const nomes = [...data.nomes, text];
    sessions.update(phone, { nomes, atual: data.atual + 1 });
    const updated = sessions.get(phone).data;

    // Salva passageiro
    await supabase.from('passageiros').insert({
      corrida_id: data.corrida_id,
      nome: text,
      ordem: data.atual
    });

    if (updated.atual <= updated.qtd) {
      await sendText(INSTANCE, phone, `👤 Nome do passageiro ${updated.atual} de ${updated.qtd}:`);
      return;
    }

    // Todos os nomes coletados — inicia corrida
    sessions.clear(phone);
    await supabase.from('corridas').update({
      status: 'em_andamento',
      iniciado_em: new Date().toISOString(),
      nomes_coletados: true
    }).eq('id', data.corrida_id);

    await sendText(INSTANCE, phone,
      `✅ *Corrida #${data.codigo} iniciada!*\n\nPassageiros: ${nomes.join(', ')}\n\nBoa viagem!\n\nQuando chegar ao destino, envie:\n*CONCLUIR ${data.codigo}*`
    );

    if (data.solicitante_whatsapp) {
      await sendText(INSTANCE_CLIENTE, data.solicitante_whatsapp,
        `🚗 *Corrida iniciada!*\n\nSua corrida #${data.codigo} está em andamento com *${motorista.nome}*.`
      );
    }
    return;
  }

  // ── CONCLUIR ──────────────────────────────────────────────────────────────
  if (upper.startsWith('CONCLUIR ')) {
    const codigo = parseInt(upper.replace('CONCLUIR ', '').trim());
    if (isNaN(codigo)) {
      await sendText(INSTANCE, phone, 'Formato inválido. Use: CONCLUIR 1042');
      return;
    }

    const { data: corrida } = await supabase
      .from('corridas')
      .select('id, codigo, status, solicitante_whatsapp')
      .eq('codigo', codigo)
      .eq('motorista_id', motorista.id)
      .maybeSingle();

    if (!corrida) {
      await sendText(INSTANCE, phone, `❌ Corrida #${codigo} não encontrada.`);
      return;
    }

    if (corrida.status !== 'em_andamento') {
      await sendText(INSTANCE, phone, `⚠️ Corrida #${codigo} não está em andamento.`);
      return;
    }

    await supabase.from('corridas').update({
      status: 'concluida',
      concluido_em: new Date().toISOString()
    }).eq('id', corrida.id);

    await sendText(INSTANCE, phone,
      `✅ *Corrida #${codigo} concluída!*\n\nObrigado, ${motorista.nome}. Bom trabalho! 👏`
    );

    if (corrida.solicitante_whatsapp) {
      await sendText(INSTANCE_CLIENTE, corrida.solicitante_whatsapp,
        `✅ *Corrida concluída!*\n\nSua corrida #${codigo} foi concluída por *${motorista.nome}*.\n\nObrigado por escolher a Telmo Transfer! 🚗`
      );
    }
    return;
  }

  // ── AJUDA ─────────────────────────────────────────────────────────────────
  await sendText(INSTANCE, phone,
    `🚗 *Telmo Transfer — Painel do Motorista*\n\n` +
    `Comandos disponíveis:\n\n` +
    `• *ACEITAR [código]* — aceitar corrida\n` +
    `• *RECUSAR [código]* — recusar corrida\n` +
    `• *INICIAR [código]* — iniciar viagem\n` +
    `• *CONCLUIR [código]* — finalizar viagem\n\n` +
    `Ex: ACEITAR 1042`
  );
}

module.exports = { handleMotorista };
