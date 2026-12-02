// Ponto de entrada: sobe o Repasse (processo filho, se REPASSE_INTERNO=1), restaura os dados do Supabase (se
// configurado), abre o banco e inicia o servidor.
const memoria = require('./memoria'); // primeiro: configura o sharp antes de qualquer uso
const config = require('./config');
const storage = require('./storage');
const repasse = require('./repasse-processo');
memoria.iniciarMonitor();

// v2.24: Repasse no mesmo serviço (REPASSE_INTERNO=1). v2.24.1: sobe antes da restauração do banco da Loja, para
// o WhatsApp não esperar por ela (e já define o REPASSE_URL interno antes de o server ser carregado).
repasse.iniciar();

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  if (storage.enabled()) {
    // v2.24.1: o Supabase pode ficar fora do ar por um tempo (01/12/2026: ~13 h). Erro passageiro (rede, 5xx):
    // tenta de novo por alguns minutos em vez de sair na hora (e derrubar o Repasse junto, em ciclo de reinícios).
    // Recusa (4xx: chave ou senha errada) não melhora com o tempo: desiste na hora. Sem a cópia, NUNCA abre um
    // banco vazio — enviá-lo depois apagaria os dados guardados.
    const TENTATIVAS = 10;
    for (let i = 1; ; i++) {
      try {
        const r = await storage.restore();
        console.log(r.restored ? `Dados restaurados do Supabase (${Math.round(r.bytes / 1024)} KB).` : `Supabase: ${r.reason}. Começando com o banco local.`);
        break;
      } catch (e) {
        const passageiro = !/respondeu 4(?!08|29)\d\d|\(4(?!08|29)\d\d\)/.test(e.message);
        console.error(`Não foi possível restaurar os dados do Supabase (tentativa ${i}/${passageiro ? TENTATIVAS : 1}): ${e.message}`);
        if (!passageiro || i >= TENTATIVAS) {
          console.error('O servidor não vai iniciar para não sobrescrever a cópia guardada. Confira o Supabase (SUPABASE_URL, SUPABASE_KEY e GIROAUTO_STORAGE_TOKEN).');
          await repasse.parar();
          process.exit(1);
        }
        await espera(Math.min(60e3, 5e3 * i));
      }
    }
  } else {
    console.log('Aviso: SUPABASE_URL/SUPABASE_SECRET_KEY não configurados. Os dados ficam só no disco deste servidor.');
  }

  // v2.24.1: outro servidor gravou a cópia do banco depois que este a baixou (ex.: o antigo salvando no deploy).
  // Não envia nada por cima: desliga o Repasse direito e sai; o Render reinicia e este baixa a versão nova.
  storage.onConflito(() => { repasse.parar().then(() => process.exit(1)); });

  const app = require('./server');
  storage.markDirty(); // envia a primeira cópia (inclui migrações de versão), depois da espera de início
  const server = app.listen(config.port, () => {
    console.log(`GiroAuto rodando em ${config.publicUrl} (porta ${config.port})`);
    // só mantém acordado se o Repasse estiver aqui; a Loja sozinha pode dormir como sempre
    if (repasse.ativo()) require('./acordado').iniciar(config.publicUrl);
    // Gera as imagens que faltam para os veículos em estoque (arte e, com a chave da IA, estacionamento).
    try { require('./arts').startTimer(); const n = require('./arts').backfill(); if (n) console.log(`Conferindo imagens de ${n} veículo(s).`); } catch (e) { console.error('Imagens:', e.message); }
  });

  let closing = false;
  const shutdown = async (sig) => {
    if (closing) return; closing = true;
    console.log(`${sig} recebido: salvando os dados antes de desligar…`);
    server.close();
    // os dois em paralelo: a Loja salva a cópia, o Repasse fecha o WhatsApp (end(), sem logout) e libera a trava
    await Promise.all([
      storage.flush().then(() => console.log('Dados salvos.'), (e) => console.error('Falha ao salvar:', e.message)),
      repasse.parar(),
    ]);
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
})();

// Sinal antes de a Loja terminar de subir (ex.: deploy enquanto ainda restaura): desliga o Repasse direito.
for (const sig of ['SIGTERM', 'SIGINT']) {
  process.once(sig, () => { if (process.listenerCount(sig) === 0) repasse.parar().then(() => process.exit(0)); });
}
