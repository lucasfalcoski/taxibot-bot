const supabase = require('../supabase');
const { sendText, sendList } = require('../evolution');
const sessions = require('../sessions');

const INSTANCE = process.env.INSTANCE_CLIENTE;

async function handleCliente(phone, message) {
  const text = (message || '').trim();
  const session = sessions.get(phone);
  const step = session?.step || 'inicio';

  // ── INÍCIO ──────────────────────────────────────────────────────────────
  if (step === 'inicio' || text.toLowerCase() === 'oi' || text.toLowerCase() === 'olá' || text === '0') {
    // Busca operação vinculada ao número
    const { data: op } = await supabase
      .from('operacoes')
      .select('id, nome, teto_bloqueado')
      .eq('whatsapp_solicitante', phone)
      .eq('ativa', true)
      .maybeSingle();

    if (!op) {
      // Tenta buscar pelo whatsapp do usuário
      const { data: usuario } = await supabase
        .from('usuarios')
        .select('operacao_id, operacoes(id, nome, teto_bloqueado, ativa)')
        .eq('whatsapp', phone)
        .maybeSingle();

      if (!usuario?.operacao_id) {
        await sendText(INSTANCE, phone,
          '❌ Número não cadastrado no sistema.\n\nFale com o responsável da sua empresa para solicitar acesso.'
        );
        return;
      }

      const operacao = usuario.operacoes;
      if (!operacao?.ativa) {
        await sendText(INSTANCE, phone, '❌ Sua operação está inativa. Entre em contato com a Telmo Transfer.');
        return;
      }

      sessions.set(phone, 'tipo_corrida', { operacao_id: operacao.id, operacao_nome: operacao.nome });
    } else {
      if (op.teto_bloqueado) {
        await sendText(INSTANCE, phone, '⚠️ Sua operação atingiu o teto de gastos do mês e está bloqueada para novas corridas.\n\nEntre em contato com a Telmo Transfer.');
        return;
      }
      sessions.set(phone, 'tipo_corrida', { operacao_id: op.id, operacao_nome: op.nome });
    }

    await sendText(INSTANCE, phone,
      `🚗 *Telmo Transfer*\nOlá! Vamos solicitar sua corrida.\n\nQual o tipo de corrida?\n\n1️⃣ Passageiro(s) com nome\n2️⃣ Passageiro(s) sem nome\n3️⃣ Somente mercadoria\n\nResponda com 1, 2 ou 3.`
    );
    sessions.set(phone, 'tipo_corrida', sessions.get(phone)?.data || {});
    return;
  }

  // ── TIPO DE CORRIDA ──────────────────────────────────────────────────────
  if (step === 'tipo_corrida') {
    const tipos = { '1': 'passageiros_nomeados', '2': 'quantidade_apenas', '3': 'mercadoria' };
    if (!tipos[text]) {
      await sendText(INSTANCE, phone, 'Por favor, responda com 1, 2 ou 3.');
      return;
    }
    sessions.update(phone, { tipo: tipos[text] });
    sessions.set(phone, 'origem', sessions.get(phone).data);
    await sendText(INSTANCE, phone, '📍 Qual é o *endereço de origem*?\n\nEx: Av. Paulista, 1000 - São Paulo');
    return;
  }

  // ── ORIGEM ───────────────────────────────────────────────────────────────
  if (step === 'origem') {
    sessions.update(phone, { origem: text });
    sessions.set(phone, 'destino', sessions.get(phone).data);
    await sendText(INSTANCE, phone, '🏁 Qual é o *endereço de destino*?\n\nEx: Rua das Flores, 200 - Campinas');
    return;
  }

  // ── DESTINO ──────────────────────────────────────────────────────────────
  if (step === 'destino') {
    sessions.update(phone, { destino: text });
    const data = sessions.get(phone).data;

    if (data.tipo === 'passageiros_nomeados') {
      sessions.set(phone, 'qtd_passageiros', data);
      await sendText(INSTANCE, phone, '👥 Quantos passageiros? (máximo 4)');
    } else if (data.tipo === 'quantidade_apenas') {
      sessions.set(phone, 'qtd_passageiros', data);
      await sendText(INSTANCE, phone, '👥 Quantos passageiros? (máximo 4)');
    } else {
      // mercadoria
      sessions.set(phone, 'descricao_carga', data);
      await sendText(INSTANCE, phone, '📦 Descreva a mercadoria a ser transportada:');
    }
    return;
  }

  // ── DESCRIÇÃO CARGA ───────────────────────────────────────────────────────
  if (step === 'descricao_carga') {
    sessions.update(phone, { descricao_carga: text });
    sessions.set(phone, 'solicitante_nome', sessions.get(phone).data);
    await sendText(INSTANCE, phone, '👤 Seu nome completo:');
    return;
  }

  // ── QTD PASSAGEIROS ───────────────────────────────────────────────────────
  if (step === 'qtd_passageiros') {
    const qtd = parseInt(text);
    if (isNaN(qtd) || qtd < 1 || qtd > 4) {
      await sendText(INSTANCE, phone, 'Por favor, informe um número entre 1 e 4.');
      return;
    }
    sessions.update(phone, { qtd_passageiros: qtd, passageiros: [], passageiro_atual: 1 });
    const data = sessions.get(phone).data;

    if (data.tipo === 'passageiros_nomeados') {
      sessions.set(phone, 'nome_passageiro', sessions.get(phone).data);
      await sendText(INSTANCE, phone, `👤 Nome do passageiro 1 de ${qtd}:`);
    } else {
      sessions.set(phone, 'solicitante_nome', sessions.get(phone).data);
      await sendText(INSTANCE, phone, '👤 Seu nome completo:');
    }
    return;
  }

  // ── NOME PASSAGEIRO ───────────────────────────────────────────────────────
  if (step === 'nome_passageiro') {
    const data = sessions.get(phone).data;
    const passageiros = [...(data.passageiros || []), { nome: text }];
    sessions.update(phone, { passageiros, passageiro_atual: data.passageiro_atual + 1 });
    const updatedData = sessions.get(phone).data;

    if (updatedData.passageiro_atual <= updatedData.qtd_passageiros) {
      await sendText(INSTANCE, phone, `👤 Nome do passageiro ${updatedData.passageiro_atual} de ${updatedData.qtd_passageiros}:`);
    } else {
      sessions.set(phone, 'solicitante_nome', updatedData);
      await sendText(INSTANCE, phone, '👤 Seu nome completo (solicitante):');
    }
    return;
  }

  // ── SOLICITANTE NOME ──────────────────────────────────────────────────────
  if (step === 'solicitante_nome') {
    sessions.update(phone, { solicitante_nome: text });
    sessions.set(phone, 'confirmar', sessions.get(phone).data);
    const data = sessions.get(phone).data;

    let resumo = `📋 *Confirme sua solicitação:*\n\n`;
    resumo += `🗺️ Origem: ${data.origem}\n`;
    resumo += `🏁 Destino: ${data.destino}\n`;
    if (data.tipo === 'passageiros_nomeados') {
      resumo += `👥 Passageiros: ${data.passageiros.map(p => p.nome).join(', ')}\n`;
    } else if (data.tipo === 'quantidade_apenas') {
      resumo += `👥 Passageiros: ${data.qtd_passageiros}\n`;
    } else {
      resumo += `📦 Carga: ${data.descricao_carga}\n`;
    }
    resumo += `👤 Solicitante: ${data.solicitante_nome}\n\n`;
    resumo += `Digite *1* para confirmar ou *2* para cancelar.`;

    await sendText(INSTANCE, phone, resumo);
    return;
  }

  // ── CONFIRMAR ─────────────────────────────────────────────────────────────
  if (step === 'confirmar') {
    if (text === '2') {
      sessions.clear(phone);
      await sendText(INSTANCE, phone, '❌ Solicitação cancelada.\n\nDigite *oi* para iniciar novamente.');
      return;
    }
    if (text !== '1') {
      await sendText(INSTANCE, phone, 'Digite *1* para confirmar ou *2* para cancelar.');
      return;
    }

    const data = sessions.get(phone).data;

    // Cria corrida no Supabase
    const { data: corrida, error } = await supabase
      .from('corridas')
      .insert({
        operacao_id: data.operacao_id,
        tipo: data.tipo,
        origem: data.origem,
        destino: data.destino,
        qtd_passageiros: data.qtd_passageiros || (data.passageiros?.length) || null,
        descricao_carga: data.descricao_carga || null,
        solicitante_nome: data.solicitante_nome,
        solicitante_whatsapp: phone,
        status: 'aguardando_motorista',
        reembolso: 'custo_luft',
        notif_enviada: false
      })
      .select('id, codigo')
      .single();

    if (error || !corrida) {
      console.error('[corrida] Erro ao criar:', error);
      await sendText(INSTANCE, phone, '❌ Erro ao registrar corrida. Tente novamente ou entre em contato com a Telmo Transfer.');
      sessions.clear(phone);
      return;
    }

    // Insere passageiros nomeados
    if (data.tipo === 'passageiros_nomeados' && data.passageiros?.length) {
      await supabase.from('passageiros').insert(
        data.passageiros.map((p, i) => ({
          corrida_id: corrida.id,
          nome: p.nome,
          ordem: i + 1
        }))
      );
    }

    sessions.clear(phone);
    await sendText(INSTANCE, phone,
      `✅ *Corrida #${corrida.codigo} registrada com sucesso!*\n\nUm motorista será atribuído em breve. Você receberá uma confirmação aqui.\n\n_Telmo Transfer · (11) 97220-7676_`
    );

    // Notifica motoristas disponíveis
    await notificarMotoristasDisponiveis(corrida.id, corrida.codigo, data);
    return;
  }

  // Mensagem não reconhecida
  await sendText(INSTANCE, phone, 'Digite *oi* para iniciar uma nova solicitação.');
}

async function notificarMotoristasDisponiveis(corridaId, codigo, data) {
  const { sendText: send } = require('./evolution');
  const INST_MOT = process.env.INSTANCE_MOTORISTA;

  const { data: motoristas } = await supabase
    .from('motoristas')
    .select('id, nome, whatsapp')
    .eq('ativo', true)
    .not('whatsapp', 'is', null);

  if (!motoristas?.length) return;

  let tipoLabel = '';
  if (data.tipo === 'passageiros_nomeados') tipoLabel = `👥 Passageiros: ${data.passageiros.map(p => p.nome).join(', ')}`;
  else if (data.tipo === 'quantidade_apenas') tipoLabel = `👥 Passageiros: ${data.qtd_passageiros} (nomes coletados no início)`;
  else tipoLabel = `📦 Carga: ${data.descricao_carga}`;

  const msg =
    `🚗 *Nova corrida disponível!*\n\n` +
    `#${codigo}\n` +
    `📍 Origem: ${data.origem}\n` +
    `🏁 Destino: ${data.destino}\n` +
    `${tipoLabel}\n\n` +
    `Digite *ACEITAR ${codigo}* para aceitar ou *RECUSAR ${codigo}* para recusar.`;

  for (const m of motoristas) {
    await send(INST_MOT, m.whatsapp, msg);
  }
}

module.exports = { handleCliente };
