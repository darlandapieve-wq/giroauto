# Família GiroAuto — monorepo

## O que é
Um só repositório e um só serviço no Render para toda a família:
- Loja: estoque, publicação em Marketplace/Instagram, gestão e resultados (rota /)
- Fotos: geração automática de fotos de veículos (rota /fotos), mesmo login e busca pela placa
- Repasse: lê anúncios de repasse em grupos do WhatsApp, edita e retransmite ao grupo "GiroAuto Repasse" (rota /repasse)

## Infraestrutura
- GitHub: darlandapieve-wq/giroauto (branch main)
- Render: UM serviço web "giroauto", Docker, plano free, Virginia, auto-deploy na main (cota grátis: 750 h/mês para o workspace inteiro; ver "Serviço único e cota do Render")
- Desde 02/12/2026 23:12 UTC o Repasse roda DENTRO do serviço "giroauto" (v2.24, processo filho). O serviço antigo "giroauto-repasse" está SUSPENSO: NUNCA reativá-lo com o Repasse interno ligado. Excluí-lo só com ordem do Darlan.
- O código do Repasse em produção é o de repasse/ deste repositório. O repositório giroauto-repasse ficou só como histórico: deploys dele não têm mais efeito.
- Supabase: desde 08/11/2026 (15:56 UTC) o Repasse também usa o projeto único "giroauto" (ver "Banco de dados único"). O projeto "giroauto-repasse" ficou congelado como referência e será pausado após a validação.
- Variáveis de ambiente dos dois apps ficam no mesmo serviço, com prefixos (LOJA_*, REPASSE_*)

## Regras sobre dados (obrigatórias)
- NUNCA criar banco ou projeto Supabase novo.
- NUNCA apagar tabelas ou dados sem autorização explícita do Darlan.
- Mudanças de banco só por migration versionada.

## Banco de dados único
- Supabase do monorepo: giroauto (ahltyukhyvkawtzvxwmq), região São Paulo.
- Repasse usa o schema "repasse". Loja e Fotos ficam no schema "giro_private" (formato atual, ver "Onde estão os dados hoje"); levar para "public" só na Fase 2.
- Projeto giroauto-repasse (qbwifhvfohujejqfjqsj): será PAUSADO após validação, nunca excluído sem ordem do Darlan.
- Antes de qualquer mudança: descobrir onde os dados estão hoje (Storage, Auth, arquivos locais no Render).
- Nada de dados importantes em disco local do Render (é apagado a cada deploy).

## Onde estão os dados hoje (levantamento de 08/11/2026)
O schema "public" dos dois projetos está vazio. Supabase Auth não é usado (0 usuários nos dois). Supabase Storage não é usado (o único bucket, tmp-g45-fotos, está vazio).

### Loja e Fotos — projeto giroauto (ahltyukhyvkawtzvxwmq)
- O banco de trabalho é um SQLite dentro do container: /data/giroauto.db (src/db.js). O disco é apagado a cada deploy.
- src/storage.js (modo "banco") copia o SQLite inteiro, comprimido, para giro_private.files, "pasta" giroauto-dados, arquivo giroauto.db. A cópia é feita 10 s a 2 min depois de cada alteração e ao receber SIGTERM. src/start.js baixa essa cópia ao iniciar.
- Cópias diárias: giroauto-dados/copias/giroauto-AAAA-MM-DD.db, mantidas por 14 dias.
- Fotos, artes, ensaios do Fotos, procurações e logos: giro_private.files, "pasta" giroauto-fotos (370 arquivos, cerca de 86 MB). O disco local é só cache.
- Acesso por funções RPC giro_* com SUPABASE_KEY (chave publicável) + GIROAUTO_STORAGE_TOKEN. O hash do token fica em giro_private.settings.
- Login e sessões são próprios, nas tabelas users e sessions do SQLite.
- Tokens da Meta, senha IMAP e sessão do Repasse ficam dentro do SQLite, criptografados com SESSION_SECRET.
- Serviços externos: Meta (Marketplace, Instagram, anúncios, WhatsApp oficial), caixa IMAP da loja (leads dos portais), Pollinations/Gemini/Anthropic (só geram, não guardam), placa/FIPE/CNPJ.
- O Fotos fala com o Repasse pela API HTTP (REPASSE_URL, hoje giroauto-repasse.onrender.com), sem acessar o banco dele.

### Repasse — projeto giroauto (ahltyukhyvkawtzvxwmq), schema "repasse"
- Desde 08/11/2026 15:56 UTC. Antes ficava no projeto giroauto-repasse (qbwifhvfohujejqfjqsj), que está congelado desde 15:48 UTC: mantido intacto, sem nenhum servidor conectado, até ser pausado.
- Tudo fica no Postgres, schema "repasse", via DATABASE_URL (src/db.js do repo giroauto-repasse). Sem DATABASE_URL, usa PGlite local (data/pglite); na nuvem, nesse caso, só mostra a página de erro.
- Números abaixo: levantamento inicial de 08/11/2026 (no corte: 286 anúncios, 560 fotos, 12.945 linhas de wa_auth).
- fotos: 595 fotos em bytea (cerca de 121 MB); anuncios: 298; mensagens: 782; grupos: 115; contatos: 54; envios: 34; poucos registros em leads, conversas, compradores e contas (1).
- wa_auth: 12.899 linhas. É a sessão Baileys do WhatsApp do número particular, com o prefixo "c1:".
- kv: a configuração da conta fica em "config:1" (fontes, destino, redução de preço, filtros).
- Login: ADMIN_SENHA (acesso de desenvolvedor). A tabela usuarios está vazia. Cookies assinados com SESSAO_SEGREDO.
- Disco local só para temporários de vídeo (ffmpeg).
- Limpezas automáticas do próprio app: mensagens com mais de 4 dias; anúncios descartados, encerrados ou filtrados depois do prazo (padrão 48 h), junto com fotos e envios. Os vendidos nunca são apagados. Se o WhatsApp responder "loggedOut", toda a wa_auth da conta é apagada.

## Riscos de perda
| Nível | App | Risco |
|---|---|---|
| Alto | Loja/Fotos | Sobrescrita no deploy: o servidor novo restaura a cópia e envia de volta logo ao subir, enquanto o antigo ainda pode salvar alterações. O mesmo vale para o painel local rodando com as chaves do Render. |
| Alto | Repasse | Dois servidores com a mesma sessão do WhatsApp (serviço antigo + monorepo, ou dois servidores do monorepo no deploy): conexão derrubada e, se vier como "loggedOut", wa_auth apagada e novo pareamento pelo QR code. |
| Médio | Loja/Fotos | Queda brusca do container: perde até cerca de 2 min de alterações. A hibernação é segura, porque o servidor recebe SIGTERM e salva antes. |
| Médio | Loja/Fotos | Banco inteiro num arquivo só: uma gravação ruim troca tudo; para voltar, só há as 14 cópias diárias. |
| Médio | Loja/Fotos | Se SESSION_SECRET mudar, as conexões da Meta, do IMAP e do Repasse precisam ser refeitas. |
| Médio | Repasse | Cópia errada da wa_auth (incompleta ou sem o prefixo c1:) obriga a parear de novo pelo QR code. |
| Médio | Os dois | Espaço: num projeto só, cerca de 245 MB do limite free de 500 MB; as fotos são o que mais cresce. |
| Baixo | Repasse | ADMIN_SENHA é o único acesso; se mudar, o login do Fotos com o Repasse quebra. |
| Baixo | Repasse | As limpezas automáticas apagam dados de propósito; a cópia não deve contar com eles. |

## Regras da migração (obrigatórias)
- O serviço antigo giroauto-repasse e o monorepo NUNCA podem ficar conectados ao WhatsApp ao mesmo tempo.
- A cópia do schema repasse para o projeto giroauto é feita com o serviço antigo SUSPENSO.
- SESSION_SECRET, ADMIN_SENHA e wa_auth (com o prefixo c1:) são levados SEM NENHUMA alteração.
- O giroauto-repasse NÃO tem SESSAO_SEGREDO definido: o segredo dos cookies é derivado da ADMIN_SENHA. Não criar um SESSAO_SEGREDO no destino (isso derrubaria os logins).
- Variáveis atuais (só os nomes): giroauto = GIROAUTO_STORAGE_TOKEN, SUPABASE_KEY, SUPABASE_URL, META_API_VERSION, SESSION_SECRET, DATA_DIR, NODE_ENV; giroauto-repasse = ANTHROPIC_API_KEY, ADMIN_SENHA, DATABASE_URL, TZ_LOCAL.
- Fase 1: unificar código e banco mantendo os formatos atuais (SQLite em giro_private para Loja/Fotos, schema repasse com fotos em bytea).
- Fase 2 (depois): limpar o giro_private (13 mil registros removidos sem conteúdo) e tirar as fotos do Repasse de dentro do banco.

## Memória no Render (medido em 08/11/2026)
- Limite: 512 MB por serviço (plano free).
- Loja/Fotos: de 60 a 130 MB no uso normal, com pico de 450 MB em 02 e 03/11/2026.
- Repasse: cresce sem parar, de cerca de 100 MB para 340 MB em uma semana, com picos de 430 MB.
- Análise (08/11): a RSS sobe em degraus nas rajadas de anúncios com foto da manhã (~12h UTC) e fica plana de madrugada, mesmo com reconexões a cada 40 min. Causa provável (não comprovada): memória nativa do sharp/libvips fragmentada na glibc, não vazamento no JS.
- Mitigação na v0.8.0 do Repasse: sharp.cache(false), sharp.concurrency(1), MALLOC_ARENA_MAX=2 no Dockerfile. O log "Memória: rss · heap JS · externa · buffers" a cada 30 min serve para confirmar: se a RSS subir com heap e externa estáveis, é memória nativa.
- Juntos, hoje, não cabem com segurança num serviço só. Medir de novo depois de uns dias com a v0.8.0.

## Plano da migração (revisado em 08/11/2026)
1. Etapa 0: backup completo e números de referência.
2. Unificar SÓ O BANCO: schema repasse copiado para o projeto giroauto. Os dois serviços do Render continuam SEPARADOS (giroauto e giroauto-repasse); o giroauto-repasse só troca a DATABASE_URL.
3. Corrigir o vazamento de memória do Repasse.
4. Unificar os serviços só depois que os dois, medidos juntos, ficarem abaixo de 450 MB.
- Na etapa 2 continuam valendo: cópia com o serviço antigo suspenso, wa_auth sem nenhuma alteração e o projeto giroauto-repasse mantido (só pausado após validação).
- A proteção contra sobrescrita no deploy (Loja/Fotos) é independente e pode ser feita a qualquer momento.

## Decisão: Express no monorepo
- O monorepo vai usar o Express 5. A Loja sobe do Express 4 para o 5; o Repasse continua como está (Express 5, ESM).
- Motivos:
  - O Express 4 está em fim de vida; o 5 é a linha atual.
  - O 5 trata erros de rotas async sozinho, o que o Repasse já usa. Descer o Repasse para o 4 deixaria erros async sem tratamento.
  - A Loja não usa os recursos que mudaram no 5 (curingas "*", parâmetros opcionais com "?", redirect('back'), req.param()), então a troca é pequena.
- Como fazer:
  - A atualização da Loja para o Express 5 é um passo separado, com os testes, e vai para produção sozinha, antes da unificação dos serviços.
  - A Loja (CommonJS) monta o Repasse (ESM) com import() dinâmico, como um Router em /repasse.

## Serviço único e cota do Render (v2.24, 25/11/2026)
- Causa da suspensão de 24/11/2026: a cota grátis é de 750 h/mês para o WORKSPACE (não por serviço). O giroauto-repasse ficava acordado 24 h com ping próprio (~720–744 h/mês sozinho) e a Loja gastou ~180 h; a cota acabou em 24/11 às 15:00 UTC e os dois ficaram suspensos até 01/12.
- Solução (escolhida pelo Darlan): opções 1 + 3 juntas.
  - Um serviço só: o Repasse roda dentro do "giroauto" como processo filho (src/repasse-processo.js, código em repasse/), em 127.0.0.1:10001. A Loja fala com ele pelo proxy /repasse e por REPASSE_URL (definida sozinha como a porta interna). Liga com REPASSE_INTERNO=1.
  - Acordado só de 06:30 às 22:30 de Brasília (src/acordado.js, KEEPALIVE_JANELA). De madrugada dorme; o GitHub Actions acorda às 06:25/06:45 (.github/workflows/acordar.yml). Os envios do Repasse já são de 07:00 às 22:00 e as mensagens da madrugada entram como "atrasadas" ao reconectar.
  - Estimativa: ~16 h × 31 = ~500 h/mês (folga de ~250 h).
- O filho NÃO herda o ambiente da Loja: recebe PATH/HOME/LANG/NODE_ENV/MALLOC_ARENA_MAX/GIRO_SSO_SEGREDO/RENDER_INSTANCE_ID/MEMORIA_LOG_MIN e as REPASSE_* sem o prefixo. NUNCA criar REPASSE_SESSAO_SEGREDO (derruba os logins).
- Memória medida de 18 a 24/11/2026: Repasse estável entre 192 e 227 MB (a v0.8.0 resolveu o crescimento), Loja entre 50 e 100 MB. Juntos ~330 MB, abaixo do critério de 450 MB.
- Montar o Repasse como Router no mesmo processo (ver "Decisão: Express no monorepo") continua sendo o objetivo de longo prazo; o processo filho é a etapa intermediária.
- O código do Repasse passa a ser mantido em repasse/ deste repositório. O repo giroauto-repasse fica só como histórico.

### Troca (cutover) — FEITA em 02/12/2026 (roteiro original abaixo, mantido como histórico)
- Feita sem suspender antes: deploy da v2.24.0 com REPASSE_DATABASE_URL criada; o Repasse interno ficou em "aguardando a trava" (mesmo banco) até o giroauto-repasse ser suspenso. Ao suspender, ele liberou a trava e o interno conectou em 6 s, sem QR code (23:12:44 → 23:12:50 UTC).
- Deploy normal do serviço único (v2.24.1, 23:24 UTC): o filho do servidor que saía liberou a trava e o do novo conectou em 13 s.
- Memória logo após a troca: Loja ~100 MB + Repasse ~130 MB.
- v2.24.0/2.24.1 acrescentaram: EMBUTIDO=1 (o Repasse interno nunca abre sem ADMIN_SENHA), vigia de memória do filho (REPASSE_RSS_MAX_MB=300 em 2 medições ou REPASSE_RSS_TETO_MB=380 → reinício controlado, sem logout), /health com o estado do Repasse, restauração da Loja que tenta de novo se o Supabase cair.
- Roteiro original:
1. No serviço giroauto, criar: REPASSE_INTERNO=1, REPASSE_DATABASE_URL, REPASSE_ADMIN_SENHA, REPASSE_ANTHROPIC_API_KEY, REPASSE_TZ_LOCAL (valores do giroauto-repasse; cópia em C:\Backups\giroauto\2026-11-08\variaveis.txt) e conferir GIRO_SSO_SEGREDO. Mudar variável pela API não faz deploy.
2. Suspender o serviço giroauto-repasse no painel do Render (SIGTERM: end() sem logout e trava liberada).
3. Merge da branch unificar-repasse na main → deploy do giroauto. O Repasse interno pega a trava (mesmo banco, mesma kv) e conecta sem QR code.
4. Conferir: /repasse abre, log "WhatsApp conectado", "grupos sincronizados", memória < 450 MB.
5. Se der errado: remover REPASSE_INTERNO (ou reverter o merge) e fazer resume do giroauto-repasse.
- Nunca reativar o giroauto-repasse com o Repasse interno ligado.

## Fotos
- Geração 100% automática integrada à página
- Gerar ângulos novos quando houver poucas fotos (ex.: só uma)
- Provedor: Pollinations (crédito Pollen). Puter descartado.

## Repasse — regras de negócio
- Fontes: Carros a Venda (Marcelo Silva), Rodrigo João Pessoa, 01 | Casa das Ofertas, Asa Repasses, #5 Repasses Cascavel
- Destino: GiroAuto Repasse
- Vendas sempre à vista no PIX
- Redução automática opcional do valor a cada reenvio (passo e piso por anúncio)
- Número conectado é o particular: NADA de resposta automática nele

## Regras de trabalho
- Push na main = produção. Testar antes.
- Segredos só em variáveis de ambiente.
- Plano free hiberna após inatividade: cuidar da conexão do WhatsApp do Repasse.

## Ferramentas
- Rodar o SkillSpector (NVIDIA) antes de instalar qualquer skill ou plugin.
- Conectores MCP: Supabase, Render e GitHub.

## Fora do escopo por enquanto
- afiliados-ml, SaaS de agendamentos e demais projetos aguardam ordem do Darlan.
- Próximo projeto a migrar: gerador de documentos de aula do IFPR.

## Estado atual / Pendências
- Levantamento de dados concluído (ver "Onde estão os dados hoje").
- BANCO UNIFICADO (etapa 2 do plano) em 08/11/2026: o Repasse usa o schema repasse do projeto giroauto desde 15:56 UTC. WhatsApp reconectou sem QR code; conferência da cópia: 31 medidas idênticas (linhas e md5 de todas as tabelas, wa_auth, c1:creds, fotos, sequências, estrutura). Schema repasse não exposto pela API (anon/authenticated sem acesso). Projeto giroauto com 183 MB.
- (Histórico até 02/12/2026: serviços SEPARADOS no Render. Hoje o Repasse roda dentro do giroauto e o Fotos fala com ele pelo REPASSE_URL interno, http://127.0.0.1:10001.)
- 1ª tentativa (14:43–15:05 UTC): abortada sem perda; o resume do Render ignora variável nova e não existe deploy de serviço suspenso.
- 2ª tentativa (15:45–15:57 UTC), com a v0.8.0 do Repasse e o interruptor WHATSAPP_DESLIGADO (ver "Lições do Render").
- Durante a 2ª tentativa, o servidor reativado no banco antigo (WhatsApp desligado, ~1,5 min) rodou a limpeza automática do app e apagou lá 16 mensagens com mais de 4 dias. Estão preservadas no dump C:\Backups\giroauto\2026-11-08\corte2\repasse-final.dump e na cópia. Nenhuma exclusão foi feita à mão no banco antigo.
- Migrations: supabase/migrations/20261108150000_repasse_estrutura.sql e 20261108150100_repasse_indices.sql (geradas do pg_dump; os dados entram entre as duas com pg_restore --data-only).
- Backups e conferências: C:\Backups\giroauto\2026-11-08\corte (1ª tentativa) e \corte2 (troca efetiva).
- PENDENTE: validar alguns dias e, com ordem do Darlan, pausar o projeto giroauto-repasse (nunca excluir).
- Etapa 0 (backup) concluída em 08/11/2026: C:\Backups\giroauto\2026-11-08 (repasse.dump, SQLite da Loja + 12 cópias diárias, 367 fotos, variaveis.txt, relatorio-etapa0.txt). Todas as cópias passaram no PRAGMA integrity_check; a queda de tamanho das cópias depois de 28/10 foi só a compressão (o banco cresceu).
- Cliente PostgreSQL 17.11 em C:\Ferramentas\pgsql.
- Repasse v0.8.0 (08/11/2026, repo giroauto-repasse, commits 23d8d29 e d00f505): trava de conexão única do WhatsApp, end() sem logout() no SIGTERM, logs da libsignal sem chaves da sessão (corrigido; os logs antigos do Render ainda contêm chaves), mitigação de memória e interruptor WHATSAPP_DESLIGADO=1.
- Loja v2.17.0 (08/11/2026): item "Repasse" no menu (só administrador) → /repasse/, proxy em streaming para o serviço do Repasse (src/repasse-proxy.js). O Repasse v0.8.1 usa caminhos relativos e atende em / e em /repasse/.
- Loja v2.18.0 + Repasse v0.9.0 (08/11/2026): integração (src/repasse-integracao.js).
  - "Do Repasse" no Estoque traz o carro com fotos, dados, FIPE e compra = preço de repasse (vehicles.repasse_origem_id evita duplicar).
  - "Enviar para a Fila do Repasse" manda o carro para a Fila, sempre pendente e com o preço de repasse da loja (Repasse: POST /api/da-loja/anuncio; só baixa fotos /media/ de LOJA_URL).
  - Usa a sessão do Repasse de quem entrou por /repasse (cookie "sessao") ou a conexão do Fotos.
  - Testado localmente de ponta a ponta. Em produção, só conferido sem login (o fluxo logado cria dados reais).
- Loja v2.19.0 (08/11/2026): rodada de usabilidade e leveza.
  - Cadastro curto no "+ Novo veículo"; formulário completo com dados primeiro e seções recolhíveis.
  - Menu em grupos; barra inferior no celular; busca Ctrl+K; ações em lote no Estoque; Painel com 4 indicadores.
  - Aviso de lead novo por Web Push (src/push.js; chaves VAPID na tabela settings, inscrições em push_subs).
  - Fotos reduzidas por padrão (sharp, 1600 px) e miniaturas WebP ?w=400 só em cache no disco.
  - Memória: sharp sem cache, MALLOC_ARENA_MAX=2, canvas sob demanda (sobe com ~60 MB em produção).
  - Painel e service worker versionados; JS e CSS com Cache-Control no-cache.
- Loja v2.19.1 + Repasse v0.9.1 (08/11/2026): login único Loja → Repasse.
  - O proxy /repasse e a integração mandam x-giro-sso (HMAC com GIRO_SSO_SEGREDO, válido 2 min) só para o administrador do sistema logado na Loja. O proxy sempre descarta um x-giro-sso vindo do navegador.
  - O Repasse aceita como sessão de desenvolvedor, conta 1. O cookie "sessao", se existir, tem prioridade.
  - GIRO_SSO_SEGREDO tem o mesmo valor nos dois serviços (cópia em C:\Backups\giroauto\2026-11-08\variaveis.txt). Se mudar num, mudar no outro.
  - Menu lateral sem rolagem (sem quadro da extensão e sem nome da loja quando há logo); comando de voz flutuante também no computador.
- Limpeza do giro_private (08/11/2026, autorizada pelo Darlan): apagados 13.823 registros removidos e vazios (~1,5 MB).
  - Backup em C:\Backups\giroauto\2026-11-08\limpeza-giro_private\removidos-vazios.csv. Os 385 arquivos ativos conferidos idênticos antes e depois.
  - Corrigido em 02/12/2026 (migration 20261202230000_giro_commit_apaga_temporario: apaga a linha temporária). Mais 285 vazios limpos, com backup em C:\Backups\giroauto\2026-12-02\limpeza-giro_private\ (ativos conferidos idênticos antes e depois).
- Suspensão de novembro: a cota de 750 h do Render acabou em 24/11 (Repasse 24 h + Loja); os dois serviços ficaram suspensos até 01/12. Em 01/12, das 01:12 às 14:24 UTC, o Supabase ficou inacessível e os dois reiniciaram em ciclo.
- Serviço único (v2.24.0, 02/12/2026) e Loja v2.24.1 (02/12/2026): proteção contra sobrescrita no deploy (versão updated_at da cópia; 1º envio só 90 s após ligar; GIROAUTO_BACKUP_INICIO_MS) e Resultados como aba da Gestão (saiu do menu).
- Monitoramento: tarefa agendada "giroauto-monitor-uso" (app Claude, às 9 h nos dias 1, 6, 11, 16, 21, 26 e 31) mede Render, Supabase e erros de cota e grava em C:\Backups\giroauto\monitoramento\AAAA-MM-DD.md. Só lê; sugere ações.
- Repasse/WhatsApp sem mensagens dos grupos desde 01/12 (última gravada: 01/12 02:47 UTC; último anúncio: 24/11): em 29/11 o WhatsApp mudou o protocolo e o Baileys publicou a versão do WhatsApp Web 2.3000.1056491763 (e, em 01/12, o Baileys 7.0.0). O 7.0.0-rc14 conectava com essa versão mas não recebia as mensagens ao vivo.
  - Repasse 0.9.5 (02/12, 23:35 UTC) tentou voltar à versão embutida no rc14 (2.3000.1043857760): o WhatsApp RECUSOU com o código 405 (cliente desatualizado) e o Repasse ficou ~16 min sem conectar. Lição: versão antiga do WhatsApp Web não é aceita; não voltar a ela.
  - Repasse 0.9.6 (02/12, 23:51 UTC): Baileys 7.0.0. Conectou com 2.3000.1056491763, sem QR, 105 grupos. O Repasse agora usa a versão que vem com o Baileys instalado (WA_VERSAO=ultima para baixar a do GitHub; WA_VERSAO=x.y.z para forçar). Darlan re-pareou o número às 23:21 UTC de 02/12 (aparelho :42); backup da wa_auth anterior em C:\Backups\giroauto\2026-12-02\wa_auth-antes-repareamento.dump.
  - A CONFIRMAR em horário comercial (grupos quietos à noite): mensagens dos 6 grupos fonte voltando a ser gravadas em repasse.mensagens e virando anúncios. Se não voltarem, investigar "No session found to decrypt message" (chaves de grupo do aparelho novo) antes de qualquer outra mudança.
- Fase 2 (fotos do Repasse fora do banco): DESCARTADA por ora (decisão do Darlan, 02/12). As fotos do Repasse são pequenas (~29 MB) e se limpam sozinhas; a tabela foi compactada (VACUUM FULL: 61 → 31 MB; banco 193 → 162 MB; 308 fotos conferidas por md5). O que cresce é a Loja (~90 MB de fotos em giro_private).
- Projeto Supabase giroauto-repasse (qbwifhvfohujejqfjqsj) PAUSADO em 02/12/2026 (nada conectado a ele). Nunca excluir sem ordem do Darlan. Branch remoto unificar-repasse apagado (já incorporado à main).

## Lições do Render (verificadas em 08/11/2026)
- "Resume" reinicia o deploy existente com as variáveis daquele deploy: uma variável alterada com o serviço suspenso NÃO entra no resume.
- Não dá para fazer deploy de serviço suspenso ("cannot deploy suspended service").
- Logo, trocar uma variável do Repasse exige um deploy com o serviço no ar, e o Render sobe o servidor novo antes de derrubar o antigo. Sem a trava de conexão única, isso põe dois servidores no WhatsApp.
- Na partida, o Repasse roda a limpeza (arquivados e mensagens antigas) e o Baileys atualiza c1:creds: qualquer subida no banco antigo invalida uma cópia já feita.
- Mudar variável pela API do Render (PUT env-var) NÃO dispara deploy sozinho.

## Trava do WhatsApp e troca de banco (Repasse v0.8.0)
- Trava em repasse.kv, chave wa_lock:c<conta>: sinal de vida a cada 20 s, expira com 90 s sem sinal; sem banco por 60 s, o servidor solta o WhatsApp. No SIGTERM: end() (nunca logout()) e a trava é marcada "liberada". Deploys normais são seguros: o servidor novo espera o antigo liberar.
- A trava vive NO BANCO: numa troca de DATABASE_URL os dois servidores olham bancos diferentes e ela não protege. Para trocar de banco, usar o roteiro abaixo.
- Roteiro testado em 08/11/2026:
  1. WHATSAPP_DESLIGADO=1 e deploy: o novo sobe sem WhatsApp e o antigo libera ao sair.
  2. Suspender.
  3. Copiar e conferir.
  4. Trocar a DATABASE_URL e remover WHATSAPP_DESLIGADO.
  5. Resume: volta o deploy anterior, banco antigo e sem WhatsApp.
  6. Deploy: só o novo conecta.
- Se a linha da trava não existe, o servidor espera WA_ESPERA_SEM_TRAVA_MS (3 min) antes de criá-la (transição de versão sem trava).
