// Repasse dentro do serviço da Loja (v2.24). Um serviço só no Render = as 750 h grátis do mês são gastas uma vez.
// O Repasse (pasta repasse/, ESM, Express 5) roda como processo filho em 127.0.0.1, porta interna, e a Loja
// continua falando com ele pelo proxy /repasse e por REPASSE_URL — o mesmo caminho de antes, só que local.
// Montar o Repasse como Router no mesmo processo (decisão do CLAUDE.md) fica para depois; assim o código dos
// dois apps não muda e um erro de um não derruba o outro.
//
// Variáveis: o filho NÃO herda o ambiente da Loja (segredos da Meta, Supabase etc.). Recebe só o básico, as
// REPASSE_* sem o prefixo (REPASSE_DATABASE_URL → DATABASE_URL, REPASSE_ADMIN_SENHA → ADMIN_SENHA…) e o
// GIRO_SSO_SEGREDO, que é o mesmo nos dois.
const { spawn } = require('node:child_process');
const path = require('node:path');

const PASTA = path.resolve(__dirname, '..', 'repasse');
const BASICAS = ['PATH', 'HOME', 'LANG', 'NODE_ENV', 'MALLOC_ARENA_MAX', 'GIRO_SSO_SEGREDO', 'RENDER_INSTANCE_ID', 'MEMORIA_LOG_MIN'];

const ativo = () => process.env.REPASSE_INTERNO === '1';
const porta = () => Number(process.env.REPASSE_PORTA_INTERNA || 10001);
const urlInterna = () => `http://127.0.0.1:${porta()}`;

function ambienteDoFilho(env = process.env, portaLoja = env.PORT || 3333) {
  const out = {};
  for (const k of BASICAS) if (env[k] != null) out[k] = env[k];
  for (const [k, v] of Object.entries(env)) {
    if (k.startsWith('REPASSE_') && !['REPASSE_INTERNO', 'REPASSE_PORTA_INTERNA', 'REPASSE_URL'].includes(k)) out[k.slice(8)] = v;
  }
  Object.assign(out, {
    PORT: String(porta()),
    HOST: '127.0.0.1',
    TZ: 'America/Sao_Paulo', // era o TZ do Dockerfile do Repasse
    KEEPALIVE: '0', // quem mantém o serviço acordado agora é a Loja (src/acordado.js), com janela de horário
    LOJA_URL: `http://127.0.0.1:${portaLoja}`,
    // v2.24.1: embutido continua exigindo ADMIN_SENHA e DATABASE_URL (escuta em 127.0.0.1, mas atende a internet
    // pelo proxy /repasse; sem isto, faltando a senha, o painel abriria sem login)
    EMBUTIDO: '1',
  });
  return out;
}

let filho = null;
let parando = false;
let tentativas = 0;
const estado = { desde: 0, reinicios: 0, rssMB: null, acima: 0, motivo: '' };

// Memória do filho (Linux/Render, /proc). O Repasse ainda cresce devagar (memória nativa do sharp/Baileys):
// acima de REPASSE_RSS_MAX_MB em 2 medições seguidas (ou do teto na hora), reinício controlado — SIGTERM, o
// Repasse fecha o WhatsApp com end() e libera a trava, e o filho novo reconecta sem QR code.
const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);
function rssDoFilho() {
  if (!filho) return null;
  try {
    const m = /VmRSS:\s+(\d+)\s+kB/.exec(require('node:fs').readFileSync(`/proc/${filho.pid}/status`, 'utf8'));
    return m ? Math.round(Number(m[1]) / 1024) : null;
  } catch { return null; }
}
function reiniciar(motivo) {
  if (!filho || parando) return;
  estado.motivo = motivo;
  console.log(`Repasse: reinício controlado (${motivo}).`);
  const f = filho;
  f.kill('SIGTERM');
  setTimeout(() => { if (filho === f) f.kill('SIGKILL'); }, 15e3).unref();
}
function vigiarMemoria() {
  const mb = estado.rssMB = rssDoFilho();
  if (mb == null) return;
  const limite = num('REPASSE_RSS_MAX_MB', 300); const teto = num('REPASSE_RSS_TETO_MB', 380);
  if (mb >= teto) return reiniciar(`memória em ${mb} MB, acima do teto de ${teto} MB`);
  estado.acima = mb >= limite ? estado.acima + 1 : 0;
  if (estado.acima >= 2) { estado.acima = 0; reiniciar(`memória em ${mb} MB, acima de ${limite} MB`); }
}
let vigia = null;

function iniciar() {
  if (!ativo() || filho) return;
  // o proxy e a integração passam a falar com o Repasse local
  process.env.REPASSE_URL = urlInterna();
  const args = ['--no-warnings=ExperimentalWarning', 'src/server.js'];
  if (process.env.REPASSE_DEMO === '1') args.push('--demo');
  filho = spawn(process.execPath, args, { cwd: PASTA, env: ambienteDoFilho(), stdio: ['ignore', 'inherit', 'inherit'] });
  const desde = estado.desde = Date.now();
  console.log(`Repasse iniciado no mesmo serviço (pid ${filho.pid}, ${urlInterna()}).`);
  if (!vigia) { vigia = setInterval(vigiarMemoria, 60e3); vigia.unref(); }
  filho.on('exit', (codigo, sinal) => {
    filho = null;
    if (parando) return;
    estado.reinicios++;
    if (estado.motivo) { // reinício controlado (memória): religa logo
      console.log(`Repasse religando após reinício controlado (${estado.motivo}).`);
      estado.motivo = '';
      setTimeout(iniciar, 3e3).unref();
      return;
    }
    // caiu sozinho: religa com espera crescente (zera se ficou de pé por mais de 10 min)
    if (Date.now() - desde > 10 * 60e3) tentativas = 0;
    const espera = Math.min(5 * 60e3, 5e3 * 2 ** tentativas++);
    console.error(`Repasse parou (código ${codigo}, sinal ${sinal}). Religando em ${Math.round(espera / 1000)} s.`);
    setTimeout(iniciar, espera).unref();
  });
}

const status = () => ({ ativo: !!filho, pid: filho?.pid || null, rss_mb: estado.rssMB, reinicios: estado.reinicios, desde: estado.desde ? new Date(estado.desde).toISOString() : null });

// SIGTERM (deploy, hibernação): o Repasse fecha o WhatsApp com end() e libera a trava; espera até 15 s.
function parar() {
  parando = true;
  clearInterval(vigia);
  if (!filho) return Promise.resolve();
  return new Promise((resolve) => {
    const t = setTimeout(() => { try { filho && filho.kill('SIGKILL'); } catch {} resolve(); }, 15e3);
    filho.once('exit', () => { clearTimeout(t); resolve(); });
    filho.kill('SIGTERM');
  });
}

module.exports = { ativo, iniciar, parar, ambienteDoFilho, urlInterna, status };
