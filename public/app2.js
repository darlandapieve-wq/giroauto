/* GiroAuto v2.1 — cadastro pela placa, proprietário, fotos prontas, importação, vender mais, gestão, equipe e app */
(function () {
  'use strict';
  const X = window.GiroExt;
  const { S, api, esc, brl, km, intl, modal, closeModal, toast, confirmBox, $, $$ } = new Proxy({}, { get: (_, k) => X[k] });
  const can = (p) => (S.me?.user?.perms || []).includes(p);
  const owner = () => S.me?.user?.role === 'admin';
  const num = (x) => parseInt(String(x ?? '').replace(/\D/g, ''), 10) || 0;
  const today = () => new Date().toISOString().slice(0, 10);
  const isMobile = () => /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || window.innerWidth < 760;
  const fmtDate = (d) => (d ? new Date(String(d).length <= 10 ? d + 'T12:00:00' : String(d).replace(' ', 'T') + 'Z').toLocaleDateString('pt-BR') : '');
  // Propriedades em que a loja ganha uma margem: consignado, parceria e outro (v2.2).
  const TERC = ['consignado', 'parceria', 'outro'];
  const decimal = (x) => Number(String(x ?? '').replace(/\./g, '').replace(',', '.')) || 0;
  // Base do lucro: compra (próprio) ou o que vai para o dono (repasse combinado, venda − margem fixa, venda × (1 − margem %)).
  function baseCalc(o, venda) {
    if (!TERC.includes(o.tipo)) return o.compra || 0;
    if (o.repasse) return o.repasse;
    if (o.margemTipo === 'valor' && o.margemValor) return Math.max(0, venda - o.margemValor);
    if (o.margemTipo !== 'valor' && o.margemValor) return Math.round(venda * (1 - o.margemValor / 100));
    return o.compra || 0;
  }
  const baseOfVehicle = (v, venda) => baseCalc({ tipo: v.proprietario_tipo, repasse: v.consig_repasse, compra: v.compra_valor, margemTipo: v.margem_tipo, margemValor: v.margem_tipo === 'valor' ? v.margem_fixa : v.consig_comissao_pct }, venda);
  const margemTxt = (v) => (v.margem_tipo === 'valor' && v.margem_fixa ? brl(v.margem_fixa) : v.consig_comissao_pct ? `${String(v.consig_comissao_pct).replace('.', ',')}%` : '');
  // Link do WhatsApp para um telefone brasileiro (com ou sem 55).
  const waLink = (tel, msg) => { const d = String(tel || '').replace(/\D/g, ''); if (d.length < 10) return ''; const n = d.length >= 12 && d.startsWith('55') ? d : '55' + d; return `https://wa.me/${n}${msg ? '?text=' + encodeURIComponent(msg) : ''}`; };
  const opt = (list, val) => list.map(([k, l]) => `<option value="${esc(k)}" ${k === val ? 'selected' : ''}>${esc(l)}</option>`).join('');

  /* ======================= Cadastro pela placa ======================= */
  function setField(id, val) {
    const el = $('#v-' + id);
    if (!el || val === undefined || val === null || val === '') return false;
    if (el.tagName === 'SELECT') {
      const o = [...el.options].find((x) => x.value === String(val) || x.textContent === String(val));
      if (!o) return false;
      el.value = o.value;
    } else el.value = val;
    el.classList.add('filled'); setTimeout(() => el.classList.remove('filled'), 2500);
    return true;
  }
  function applyVehicleData(d) {
    const map = ['marca', 'modelo', 'versao', 'ano_fab', 'ano_modelo', 'cor', 'combustivel', 'fipe', 'placa'];
    let n = 0;
    for (const k of map) if (setField(k, d[k])) n++;
    if (d.fipe_codigo) { $('#v-fipe_codigo') && ($('#v-fipe_codigo').value = d.fipe_codigo); }
    if (d.fipe_ref) { $('#v-fipe_ref') && ($('#v-fipe_ref').value = d.fipe_ref); }
    if (d.municipio_placa) { $('#v-municipio_placa') && ($('#v-municipio_placa').value = d.municipio_placa); }
    const info = $('#plateInfo');
    if (info) {
      const ops = d.fipe_opcoes || [];
      info.innerHTML = `<div class="okbox">Preenchido: <b>${esc([d.marca, d.modelo, d.versao].filter(Boolean).join(' '))}</b>${d.ano_modelo ? ` · ${esc(d.ano_fab || '')}/${esc(d.ano_modelo)}` : ''}${d.fipe ? ` · FIPE ${brl(d.fipe)}${d.fipe_ref ? ` (${esc(d.fipe_ref)})` : ''}` : ''}. <span class="note">Fonte: ${esc(d.fonte || '')}${d.modelo_documento ? ` · no documento: ${esc(d.modelo_documento)}` : ''}${d.cilindrada ? ` · ${esc(d.cilindrada)}` : ''}. Confira antes de salvar.</span></div>
        ${ops.length > 1 ? `<div class="f" style="margin-top:8px"><label for="pb-ver">Versão FIPE (a mais parecida já foi escolhida)</label><select id="pb-ver">${ops.map((o, i) => `<option value="${i}">${esc(o.modelo)} · ${brl(o.valor)} · ${esc(o.codigo)}</option>`).join('')}</select></div>` : ''}`;
      const sel = $('#pb-ver');
      if (sel) sel.onchange = () => {
        const o = ops[Number(sel.value)];
        const parts = o.modelo.split(/\s+/); parts.shift();
        setField('versao', parts.join(' ')); setField('fipe', o.valor);
        if ($('#v-fipe_codigo')) $('#v-fipe_codigo').value = o.codigo;
      };
    }
    return n;
  }

  async function plateSearch(placa, btn) {
    const info = $('#plateInfo');
    const p = String(placa || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!/^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(p)) { toast('Digite a placa no formato ABC1234 ou ABC1D23.'); return null; }
    if (btn) { btn.disabled = true; btn.textContent = 'Buscando…'; }
    if (info) info.innerHTML = '<div class="infobox">Buscando os dados da placa…</div>';
    try {
      let d = await api('GET', `/api/plate/${p}`);
      if (!d.encontrado && d.precisa_extensao) {
        if (info) info.innerHTML = '<div class="infobox">Os sites de consulta não responderam ao servidor. Tentando pelo seu navegador (extensão do GiroAuto)…</div>';
        for (const url of d.urls || [d.url]) {
          const r = await X.extSend({ cmd: 'plateLookup', url }, 35000);
          if (!r?.ok || !r.html) continue;
          const t = await api('POST', `/api/plate/${p}/html`, { html: r.html, url }).catch(() => null);
          if (t?.encontrado) { d = t; break; }
        }
      }
      if (d.encontrado) { applyVehicleData(d); return d; }
      // Sem resposta automática: o usuário abre a consulta, copia a página e cola aqui (funciona sem extensão).
      const urls = d.urls || [d.url];
      const ext = X.S.extInfo; const extOld = ext && String(ext.version || '0').split('.').map(Number)[1] < 7 && String(ext.version || '0').startsWith('1.');
      if (info) {
        info.innerHTML = `<div class="warnbox"><b>Os sites de consulta bloquearam a busca automática desta vez.</b> ${!ext ? 'Com a <a class="link" href="#config">extensão do Chrome</a> instalada, a busca acontece pelo seu navegador e costuma funcionar.' : extOld ? `Sua extensão é a v${esc(ext.version)}: <a class="link" href="#config">atualize para a v1.7</a> para buscar pelo seu navegador.` : ''}
          <div style="margin-top:8px"><b>Jeito rápido:</b> 1) abra a consulta: ${urls.map((u) => `<a class="btn sm" href="${esc(u)}" target="_blank" rel="noopener">${esc(new URL(u).hostname.replace('www.', ''))}</a>`).join(' ')} 2) na página, aperte <b>Ctrl+A</b> e <b>Ctrl+C</b> (no celular: Selecionar tudo &gt; Copiar) 3) cole aqui:</div>
          <textarea id="pb-paste" rows="3" placeholder="Cole aqui o conteúdo da página da placa" style="width:100%;margin-top:6px"></textarea>
          <div class="btnrow" style="margin-top:6px"><button class="btn sm primary" type="button" id="pb-read">Preencher com o texto colado</button><button class="btn sm" type="button" id="pb-fipe2">Usar a Tabela FIPE</button></div></div>`;
        $('#pb-fipe2').onclick = () => fipeModal((f) => applyVehicleData({ ...f, placa: p }));
        const readPaste = async () => {
          const txt = $('#pb-paste').value.trim(); if (txt.length < 20) return;
          try { const t = await api('POST', `/api/plate/${p}/html`, { html: txt, url: urls[0] }); applyVehicleData(t); }
          catch (e) { toast(e.message, 6000); }
        };
        $('#pb-read').onclick = readPaste;
        $('#pb-paste').addEventListener('paste', () => setTimeout(readPaste, 50));
      }
    } catch (e) { if (info) info.innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    finally { if (btn) { btn.disabled = false; btn.textContent = 'Buscar dados'; } }
    return null;
  }

  // Tabela FIPE gratuita: Tipo → Marca → Modelo → Ano.
  function fipeModal(onPick) {
    modal(`<h3>Tabela FIPE</h3><p>Escolha marca, modelo e ano. O GiroAuto preenche versão, combustível e o valor FIPE.</p>
      <div class="fields">
        <div class="f w6"><label for="fp-tipo">Tipo</label><select id="fp-tipo"><option value="carros">Carros e utilitários</option><option value="motos">Motos</option><option value="caminhoes">Caminhões</option></select></div>
        <div class="f w6"><label for="fp-marca">Marca</label><select id="fp-marca"><option>Carregando…</option></select></div>
        <div class="f w6"><label for="fp-modelo">Modelo</label><input id="fp-filtro" placeholder="Filtrar modelos (ex.: Onix LT)" style="margin-bottom:6px"><select id="fp-modelo" size="6" disabled></select></div>
        <div class="f w6"><label for="fp-ano">Ano / combustível</label><select id="fp-ano" disabled></select></div>
      </div>
      <div id="fp-res"></div><div class="err" id="fp-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="fp-ok" type="button" disabled>Preencher</button></div>`, true);
    let modelos = []; let picked = null;
    const err = (m) => { $('#fp-err').textContent = m; $('#fp-err').hidden = !m; };
    const tipo = () => $('#fp-tipo').value;
    const loadMarcas = async () => {
      try { const ms = await api('GET', `/api/fipe/${tipo()}/marcas`); $('#fp-marca').innerHTML = '<option value="">Selecione</option>' + ms.map((m) => `<option value="${m.codigo}">${esc(m.nome)}</option>`).join(''); err(''); }
      catch (e) { err(e.message); }
    };
    const renderModelos = () => {
      const q = $('#fp-filtro').value.toLowerCase().split(/\s+/).filter(Boolean);
      $('#fp-modelo').innerHTML = modelos.filter((m) => q.every((w) => m.nome.toLowerCase().includes(w))).slice(0, 300).map((m) => `<option value="${m.codigo}">${esc(m.nome)}</option>`).join('');
    };
    $('#fp-tipo').onchange = loadMarcas;
    $('#fp-marca').onchange = async () => {
      $('#fp-modelo').disabled = true; $('#fp-ano').disabled = true; $('#fp-ok').disabled = true;
      try { modelos = await api('GET', `/api/fipe/${tipo()}/marcas/${$('#fp-marca').value}/modelos`); renderModelos(); $('#fp-modelo').disabled = false; err(''); } catch (e) { err(e.message); }
    };
    $('#fp-filtro').oninput = renderModelos;
    $('#fp-modelo').onchange = async () => {
      try {
        const anos = await api('GET', `/api/fipe/${tipo()}/marcas/${$('#fp-marca').value}/modelos/${$('#fp-modelo').value}/anos`);
        $('#fp-ano').innerHTML = '<option value="">Selecione</option>' + anos.map((a) => `<option value="${esc(a.codigo)}">${esc(a.nome.replace(/^32000/, 'Zero km'))}</option>`).join('');
        $('#fp-ano').disabled = false; err('');
      } catch (e) { err(e.message); }
    };
    $('#fp-ano').onchange = async () => {
      try {
        picked = await api('GET', `/api/fipe/${tipo()}/marcas/${$('#fp-marca').value}/modelos/${$('#fp-modelo').value}/anos/${$('#fp-ano').value}`);
        $('#fp-res').innerHTML = `<div class="okbox"><b>${esc(picked.marca)} ${esc(picked.modelo)} ${esc(picked.versao)}</b> · ${esc(picked.ano_modelo)} · FIPE <b>${brl(picked.fipe)}</b> (${esc(picked.fipe_ref)})</div>`;
        $('#fp-ok').disabled = false; err('');
      } catch (e) { err(e.message); }
    };
    $('#fp-ok').onclick = () => { closeModal(); onPick({ ...picked, ano_fab: picked.ano_modelo }); };
    loadMarcas();
  }

  /* ======================= Formulário do veículo ======================= */
  function ownerPanelHtml(d) {
    const P = S.me.options.propriedade || [];
    const D = S.me.options.documentacao || [];
    const tipo = d.proprietario_tipo || 'proprio';
    const doc = d.doc_tipo || 'loja';
    const radios = (name, list, val) => `<div class="owners">${list.map((p) => `<label class="check"><input type="radio" name="${name}" value="${p.key}" ${p.key === val ? 'checked' : ''}><div><b>${esc(p.label.split(' (')[0])}</b>${p.label.includes('(') ? `<span>${esc(p.label.split('(')[1].replace(')', ''))}</span>` : ''}</div></label>`).join('')}</div>`;
    return `<div class="panel" id="ownerPanel">
      <h2>Proprietário e documentação</h2>
      <h3 class="dest-h">Proprietário</h3>
      ${radios('v-ptipo', P, tipo)}
      <div id="ownerExtra" ${tipo !== 'proprio' ? '' : 'hidden'}>
        <div class="fields" style="margin-top:12px">
          <div class="f w3"><label for="v-proprietario_nome">Nome do proprietário</label><input id="v-proprietario_nome" value="${esc(d.proprietario_nome || '')}"></div>
          <div class="f w3"><label for="v-proprietario_tel">Telefone / WhatsApp</label><input id="v-proprietario_tel" value="${esc(d.proprietario_tel || '')}" inputmode="tel"></div>
          <div class="f"><label for="v-proprietario_doc">CPF / CNPJ</label><input id="v-proprietario_doc" value="${esc(d.proprietario_doc || '')}" inputmode="numeric"></div>
          <div class="f w3" id="consigBox" ${TERC.includes(tipo) ? '' : 'hidden'}><label for="v-margem_valor">Margem da loja na venda</label><div class="inline2"><select id="v-margem_tipo" aria-label="Tipo de margem"><option value="pct" ${d.margem_tipo !== 'valor' ? 'selected' : ''}>%</option><option value="valor" ${d.margem_tipo === 'valor' ? 'selected' : ''}>R$</option></select><input id="v-margem_valor" inputmode="decimal" value="${esc(d.margem_tipo === 'valor' ? (d.margem_fixa || '') : (d.consig_comissao_pct ? String(d.consig_comissao_pct).replace('.', ',') : ''))}" placeholder="${d.margem_tipo === 'valor' ? 'ex.: 3000' : 'ex.: 8'}"></div><span class="hint">O que a loja ganha com a venda. Entra no lucro da loja.</span></div>
        </div>
      </div>
      <h3 class="dest-h">Documentação</h3>
      ${radios('v-dtipo', D, doc)}
      <div class="fields" style="margin-top:10px">
        <div class="f" id="procBox" ${doc === 'procuracao' ? '' : 'hidden'}><label for="v-procuracao_validade">Procuração válida até</label><input id="v-procuracao_validade" type="date" value="${esc(d.procuracao_validade || '')}"></div>
        <div class="f w6"><label for="v-proprietario_obs">Observações</label><textarea id="v-proprietario_obs" rows="2" placeholder="Valor mínimo combinado, prazo, quem paga a preparação, chave reserva, situação do documento…">${esc(d.proprietario_obs || '')}</textarea></div>
      </div>
      <div id="procUpload" ${doc === 'procuracao' ? '' : 'hidden'} style="margin-top:8px">${procHtml(d)}</div>
      <h3 class="dest-h">Identificação</h3>
      <div class="fields">
        <div class="f"><label for="v-renavam">Renavam</label><input id="v-renavam" value="${esc(d.renavam || '')}" inputmode="numeric" maxlength="11"></div>
        <div class="f"><label for="v-chassi">Chassi</label><input id="v-chassi" value="${esc(d.chassi || '')}" maxlength="17" style="text-transform:uppercase"></div>
        <div class="f"><label for="v-municipio_placa">Município da placa</label><input id="v-municipio_placa" value="${esc(d.municipio_placa || '')}"></div>
        <input type="hidden" id="v-fipe_codigo" value="${esc(d.fipe_codigo || '')}"><input type="hidden" id="v-fipe_ref" value="${esc(d.fipe_ref || '')}">
      </div>
      <p class="note">Esses dados ficam só no painel da loja e não aparecem nos anúncios.</p>
    </div>`;
  }
  function procHtml(d) {
    if (!d.id) return '<p class="note">Salve o veículo para anexar a procuração (PDF ou foto).</p>';
    return d.tem_procuracao
      ? `<div class="okbox conn-row"><span>Procuração anexada.</span><span><a class="btn sm" href="/api/vehicles/${d.id}/procuracao" target="_blank" rel="noopener">Ver</a> <label class="btn sm">Trocar<input type="file" id="procFile" accept="application/pdf,image/jpeg,image/png" hidden></label> <button class="btn sm ghost danger" type="button" id="procDel">Remover</button></span></div>`
      : `<label class="drop" style="padding:12px"><b>Anexar procuração</b> (PDF ou foto, até 10 MB)<input type="file" id="procFile" accept="application/pdf,image/jpeg,image/png" hidden></label>`;
  }

  X.readDraft = (d) => {
    const t = $('input[name="v-ptipo"]:checked'); if (t) d.proprietario_tipo = t.value;
    const dt = $('input[name="v-dtipo"]:checked'); if (dt) d.doc_tipo = dt.value;
    readGestao(d);
    if ($('#v-margem_tipo')) {
      d.margem_tipo = $('#v-margem_tipo').value;
      if (d.margem_tipo === 'valor') { d.margem_fixa = num($('#v-margem_valor').value); d.consig_comissao_pct = 0; }
      else { d.consig_comissao_pct = String(decimal($('#v-margem_valor').value)); d.margem_fixa = 0; }
    }
    if ($('#salePanel')) d._sale = saleBody();
    ['proprietario_nome', 'proprietario_tel', 'proprietario_doc', 'procuracao_validade', 'proprietario_obs', 'renavam', 'chassi', 'municipio_placa', 'fipe_codigo', 'fipe_ref']
      .forEach((k) => { const el = $('#v-' + k); if (el) d[k] = el.value; });
  };

  function enhanceForm() {
    const d = S.draft; if (!d) return;
    if (can('cadastrar') || can('gestao')) prepFormPanel();
    // Busca pela placa no topo do formulário
    const dados = $('#v-marca')?.closest('.panel');
    if (dados && !$('#plateBar') && can('cadastrar')) {
      dados.querySelector('h2').insertAdjacentHTML('afterend', `<div class="platebar" id="plateBar">
        <div class="f"><label for="pb-placa">Placa</label><input id="pb-placa" value="${esc(d.placa || '')}" maxlength="8" placeholder="ABC1D23" style="text-transform:uppercase;font-family:var(--f-mono);font-size:18px"></div>
        <button class="btn primary" id="pbGo" type="button">Buscar dados</button>
        <button class="btn" id="pbFipe" type="button">Tabela FIPE</button>
      </div><div id="plateInfo"></div>`);
      $('#pbGo').onclick = () => { setField('placa', $('#pb-placa').value.toUpperCase().replace(/[^A-Z0-9]/g, '')); plateSearch($('#pb-placa').value, $('#pbGo')); };
      $('#pb-placa').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#pbGo').click(); } };
      $('#pbFipe').onclick = () => fipeModal((f) => applyVehicleData(f));
      const vp = $('#v-placa');
      // v2.19: uma só PLACA no formulário (a da busca); o campo antigo fica escondido e sincronizado
      if (vp) { vp.closest('.f').hidden = true; $('#pb-placa').oninput = () => { vp.value = $('#pb-placa').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7); }; }
    }
    // Proprietário e identificação
    if (!$('#ownerPanel') && dados) {
      // v2.6: proprietário na coluna esquerda, logo abaixo dos dados (antes dos destaques).
      ($('#vfDados') || dados).insertAdjacentHTML('afterend', ownerPanelHtml(d));
      $$('input[name="v-ptipo"]').forEach((r) => { r.onchange = () => { $('#ownerExtra').hidden = r.value === 'proprio'; $('#consigBox').hidden = !TERC.includes(r.value); gestaoSync(); }; });
      if ($('#v-margem_tipo')) $('#v-margem_tipo').onchange = () => { $('#v-margem_valor').placeholder = $('#v-margem_tipo').value === 'valor' ? 'ex.: 3000' : 'ex.: 8'; gestaoSync(); };
      $$('input[name="v-dtipo"]').forEach((r) => { r.onchange = () => { $('#procBox').hidden = r.value !== 'procuracao'; $('#procUpload').hidden = r.value !== 'procuracao'; }; });
      bindProc(d);
    }
    // Gestão do veículo: compra, origem, manutenções feitas e custos previstos, com o lucro previsto na hora.
    if (can('financeiro') && $('#ownerPanel') && !$('#gestaoPanel')) {
      // Gestão do veículo na coluna direita, logo abaixo das fotos.
      ($('#vfFotos') || $('#ownerPanel')).insertAdjacentHTML('afterend', '<div class="panel" id="gestaoPanel"><div class="loading">Carregando…</div></div>');
      gestaoPanel(d);
    }
    // Câmera no celular e ferramenta de desfoque
    const drop = $('#drop');
    if (drop && !$('#camBtn')) {
      drop.insertAdjacentHTML('afterend', `<div class="btnrow" style="margin-top:8px"><label class="btn" id="camBtn">📷 Tirar fotos<input type="file" id="camInput" accept="image/*" capture="environment" multiple hidden></label>${d.id ? '<span class="note">Dica: toque numa foto salva e use <b>Desfocar placa</b>.</span>' : ''}</div>`);
      $('#camInput').onchange = () => { const inp = $('#v-fotos'); const dt = new DataTransfer(); [...$('#camInput').files].forEach((f) => dt.items.add(f)); inp.files = dt.files; inp.dispatchEvent(new Event('change')); $('#camInput').value = ''; };
    }
    decoratePhotos(d);
    // Venda já feita: atalho para editar os dados da venda.
    if (d.id && d.status === 'vendido' && can('vender') && !$('#salePanel') && dados) {
      // Venda ocupa a largura toda, abaixo das duas colunas.
      const anchor = $('.vform') || $('#gestaoPanel') || dados;
      anchor.insertAdjacentHTML('afterend', '<div class="panel" id="salePanel" style="margin-top:12px"><div class="loading">Carregando…</div></div>');
      salePanel(d);
    }
    recolhiveis();
  }

  // v2.19: seções secundárias do cadastro recolhidas (título vira botão). Dados e Fotos ficam sempre abertos.
  // Lembra no navegador quais a pessoa deixou abertas.
  const RECOLHE = ['ownerPanel', 'prepPanel', 'vfDest', 'gestaoPanel', 'artsPanel'];
  const abertos = () => { try { return new Set(JSON.parse(localStorage.getItem('vf-abertos') || '[]')); } catch { return new Set(); } };
  function recolhiveis() {
    const ab = abertos();
    for (const id of RECOLHE) {
      const p = $('#' + id);
      if (!p || p.dataset.rec) continue;
      p.dataset.rec = '1';
      p.classList.add('recolhe');
      p.classList.toggle('fechado', !ab.has(id));
    }
  }
  if (!X._recolheBind) {
    X._recolheBind = true;
    document.addEventListener('click', (e) => {
      const h = e.target.closest('.panel.recolhe > h2');
      if (!h || e.target.closest('button,a,input,select,label')) return;
      const p = h.parentElement;
      p.classList.toggle('fechado');
      const ab = abertos();
      if (p.classList.contains('fechado')) ab.delete(p.id); else ab.add(p.id);
      try { localStorage.setItem('vf-abertos', JSON.stringify([...ab])); } catch {}
    });
    // o painel de gestão e a arte chegam depois (carregamento assíncrono): marca quando aparecerem
    new MutationObserver(() => { if (S.view === 'novo') recolhiveis(); }).observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
  }
  /* ---------- Gestão do veículo dentro do cadastro (v2.1) ---------- */
  const pct = (x) => String(x ?? 0).replace('.', ',');
  const tipoAtual = () => $('input[name="v-ptipo"]:checked')?.value || S.draft?.proprietario_tipo || 'proprio';
  const consigOf = () => TERC.includes(tipoAtual());
  async function salePanel(d) {
    const v = S.vehicles.find((x) => x.id === d.id) || d;
    const sellers = await api('GET', '/api/team/sellers').catch(() => []);
    const box = $('#salePanel'); if (!box) return;
    box.innerHTML = `<h2>Venda</h2><p class="lead">Dados da venda deste carro. São salvos junto com o botão Salvar.</p>${saleFieldsHtml(v, sellers, true)}`;
    bindSaleFields(v);
  }
  async function gestaoPanel(d) {
    const g = d._g || (d._g = { costs: [], novos: [] });
    try {
      await loadPartners();
    } catch (e) { $('#gestaoPanel').innerHTML = `<div class="err">${esc(e.message)}</div>`; return; }
    const O = S.me.options;
    const dataCompra = d._fin?.compra_data ?? (d.compra_data || (d.created_at ? String(d.created_at).slice(0, 10) : today()));
    const fin = d._fin || {};
    const consig = consigOf();
    const base = fin.base ?? (consig ? (d.consig_repasse || '') : (d.compra_valor || ''));
    $('#gestaoPanel').innerHTML = `<h2>Gestão do veículo</h2>
      <p class="lead">Compra e lucro previsto, calculado na hora. Não aparece nos anúncios.</p>
      <div class="fields">
        <div class="f"><label for="g-cv" id="g-cv-l">${consig ? 'Repasse ao dono (R$)' : 'Valor de compra (R$)'}</label><input id="g-cv" inputmode="numeric" value="${esc(base || '')}" placeholder="${consig ? 'ou a comissão % acima' : 'ex.: 52000'}"></div>
        <div class="f"><label for="g-cd">Data da compra</label><input id="g-cd" type="date" value="${esc(dataCompra || '')}"></div>
        <div class="f"><label for="g-or">Origem da compra</label><select id="g-or"><option value="">Selecione</option>${(O.origem || []).map((o) => `<option value="${o.key}" ${o.key === (fin.compra_origem ?? d.compra_origem) ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
        <div class="f w3"><label for="g-cf">Comprado de</label><input id="g-cf" value="${esc(fin.compra_de ?? (d.compra_de || ''))}" placeholder="Nome do vendedor, loja ou leilão"></div>
        <div class="f"><label for="g-ct">WhatsApp de quem vendeu</label><input id="g-ct" inputmode="tel" value="${esc(fin.compra_de_tel ?? (d.compra_de_tel || ''))}" placeholder="(44) 99999-0000">${(fin.compra_de_tel ?? d.compra_de_tel) ? `<span class="hint"><a class="link" href="${esc(waLink(fin.compra_de_tel ?? d.compra_de_tel))}" target="_blank" rel="noopener">abrir WhatsApp</a></span>` : ''}</div>
        ${d.troca_de_id ? `<div class="f w6"><span class="pill p-info">🔁 Entrou na troca de <button class="vlink" type="button" data-vp="${d.troca_de_id}">outro veículo</button></span></div>` : ''}
      </div>
      <p class="note" style="margin:10px 0 0">Manutenções, preparação e outros gastos do carro ficam no quadro <b>Entrada, preparação e custos</b> (a fazer = previsto, feito = realizado).</p>
      <div class="calc" id="g-calc"></div>`;
    gestaoSync();
    ['#g-cv', '#v-preco', '#v-preco_oferta', '#v-margem_valor'].forEach((s) => { const el = $(s); if (el) el.addEventListener('input', gestaoSync); });
  }
  // Recalcula a previsão de lucro com o que está na tela.
  function gestaoSync() {
    const box = $('#g-calc'); const d = S.draft; if (!box || !d?._g) return;
    const consig = consigOf();
    if ($('#g-cv-l')) { $('#g-cv-l').textContent = consig ? 'Repasse fixo ao dono (R$, opcional)' : 'Valor de compra (R$)'; $('#g-cv').placeholder = consig ? 'se não usar a margem' : 'ex.: 52000'; }
    const preco = num($('#v-preco_oferta')?.value) || num($('#v-preco')?.value);
    const { feitos, prev } = prepTotais(d);
    const mt = $('#v-margem_tipo')?.value || d.margem_tipo || 'pct';
    const mv = $('#v-margem_valor') ? (mt === 'valor' ? num($('#v-margem_valor').value) : decimal($('#v-margem_valor').value)) : (mt === 'valor' ? d.margem_fixa : d.consig_comissao_pct);
    const base = preco || num($('#g-cv').value) ? baseCalc({ tipo: tipoAtual(), repasse: consig ? num($('#g-cv').value) : 0, compra: consig ? 0 : num($('#g-cv').value), margemTipo: mt, margemValor: mv }, preco) : 0;
    const impPct = Number(S.me.store.impostos_pct || 0);
    const imp = Math.round(preco * impPct / 100);
    const lucro = preco - base - feitos - prev - imp;
    const margem = preco ? Math.round((lucro / preco) * 1000) / 10 : 0;
    const line = (l, v, cls = '') => `<div class="cl ${cls}"><span>${l}</span><b>${v}</b></div>`;
    box.innerHTML = `<h3 class="dest-h">Previsão de lucro</h3>
      ${line(`Preço do anúncio${num($('#v-preco_oferta')?.value) ? ' (oferta)' : ''}`, preco ? brl(preco) : '—')}
      ${consig && preco && base ? line('Margem da loja', brl(preco - base)) : ''}
      ${line(consig ? '− Repasse ao dono' : '− Valor de compra', base ? brl(base) : '—')}
      ${line('− Custos feitos', brl(feitos))}
      ${line('− Custos a fazer (previstos)', brl(prev))}
      ${impPct ? line(`− Impostos (${pct(impPct)}%)`, brl(imp)) : ''}
      ${preco && base ? line('= Lucro previsto', `${brl(lucro)} <small>${pct(margem)}% de margem</small>`, `tot ${lucro < 0 ? 'neg' : 'pos'}`) : `<p class="note">Informe o preço e ${consig ? 'a margem da loja (em Proprietário) ou o repasse ao dono' : 'o valor de compra'} para ver o lucro previsto.</p>`}
      ${consig ? '' : `<p class="note">Investimento total: <b>${brl(base + feitos + prev)}</b> (compra + custos feitos + a fazer).</p>`}`;
  }
  function readGestao(d) {
    if (!$('#gestaoPanel') || !$('#g-cv')) return;
    const consig = consigOf();
    d._fin = { base: $('#g-cv').value, compra_data: $('#g-cd').value, compra_origem: $('#g-or').value, compra_de: $('#g-cf').value, compra_de_tel: $('#g-ct').value };
    d._fin[consig ? 'consig_repasse' : 'compra_valor'] = num($('#g-cv').value);
  }
  X.afterSave = async (v, d) => {
    if (d._sale && v.status === 'vendido' && can('vender')) await api('PUT', `/api/vehicles/${v.id}/sale`, d._sale);
    if (!can('financeiro') || !d._fin) return;
    const { base, ...body } = d._fin;
    await api('PUT', `/api/vehicles/${v.id}/finance`, body);
    for (const c of d._g?.novos || []) await api('POST', `/api/vehicles/${v.id}/costs`, c);
    if (d._g) d._g.novos = [];
  };

  // Cadastro rápido de parceiro dentro do próprio pop-up (sem sair para a aba Parceiros).
  function partnerInline(select, host, tipoSug) {
    if (!can('parceiros') && !can('financeiro')) return toast('Seu usuário não pode cadastrar parceiros.');
    const tipos = Object.entries(PARTNERS?.tipos || {});
    const guess = { mecanica: 'oficina', eletrica: 'eletrica', funilaria: 'funilaria', estetica: 'estetica', lavagem: 'lavador', pneus: 'pneus', despachante: 'despachante', documentacao: 'despachante', vistoria: 'vistoria', manutencao: 'oficina', loja_parceira: 'loja_parceira' }[tipoSug] || 'oficina';
    host.innerHTML = `<div class="inline-form"><b>Novo parceiro</b>
      <div class="fields">
        <div class="f w3"><label for="ip-n">Nome</label><input id="ip-n" placeholder="Oficina do Zé"></div>
        <div class="f"><label for="ip-t">Tipo</label><select id="ip-t">${opt(tipos, guess)}</select></div>
        <div class="f"><label for="ip-w">WhatsApp</label><input id="ip-w" inputmode="tel" placeholder="(44) 99999-0000"></div>
        <div class="f w3"><label for="ip-c">Contato</label><input id="ip-c" placeholder="José"></div>
      </div>
      <div class="err" id="ip-err" hidden></div>
      <div class="btnrow" style="justify-content:flex-end"><button class="btn sm" type="button" id="ip-x">Cancelar</button><button class="btn sm primary" type="button" id="ip-ok">Salvar parceiro</button></div></div>`;
    $('#ip-n').focus();
    $('#ip-x').onclick = () => { host.innerHTML = ''; };
    $('#ip-ok').onclick = async () => {
      try {
        const r = await api('POST', '/api/partners', { nome: $('#ip-n').value, tipo: $('#ip-t').value, whatsapp: $('#ip-w').value, contato: $('#ip-c').value });
        PARTNERS = { ...PARTNERS, partners: r.partners };
        const p = r.partners.find((x) => x.id === r.id);
        select.insertAdjacentHTML('beforeend', `<option value="${r.id}">${esc(p?.nome || $('#ip-n').value)}${p && select.id === 'lc-p' ? ` (${esc(p.tipo_label)})` : ''}</option>`);
        select.value = String(r.id); select.dispatchEvent(new Event('change'));
        host.innerHTML = ''; toast('Parceiro cadastrado');
      } catch (e) { $('#ip-err').textContent = e.message; $('#ip-err').hidden = false; }
    };
  }

  function bindProc(d) {
    const f = $('#procFile');
    if (f) f.onchange = async () => {
      const fd = new FormData(); fd.append('arquivo', f.files[0]);
      try { const v = await api('POST', `/api/vehicles/${d.id}/procuracao`, fd); d.tem_procuracao = v.tem_procuracao; $('#procUpload').innerHTML = procHtml(d); bindProc(d); toast('Procuração anexada'); }
      catch (e) { toast(e.message, 6000); }
    };
    const del = $('#procDel');
    if (del) del.onclick = () => confirmBox('Remover a procuração?', 'O arquivo anexado será apagado.', 'Remover', async () => {
      await api('DELETE', `/api/vehicles/${d.id}/procuracao`); d.tem_procuracao = false; $('#procUpload').innerHTML = procHtml(d); bindProc(d);
    }, true);
  }
  function decoratePhotos(d) {
    if (!d.id) return;
    $$('#photos .ph').forEach((el, i) => {
      const p = d.photos[i]; if (!p || el.querySelector('[data-blur]')) return;
      el.querySelector('.tools')?.insertAdjacentHTML('beforeend', `<button type="button" data-blur="${p.id}" title="Desfocar placa ou detalhe">Desfocar</button>`);
    });
    $$('[data-blur]').forEach((b) => { b.onclick = () => blurEditor(d, d.photos.find((p) => p.id === Number(b.dataset.blur))); });
  }

  // Desfoque manual: arraste um retângulo sobre a placa e salve.
  function blurEditor(d, photo) {
    modal(`<h3>Desfocar placa</h3><p>Arraste sobre a placa (ou o que quiser esconder). Pode marcar mais de uma área.</p>
      <div style="position:relative;max-height:60vh;overflow:auto"><canvas id="bl-c" style="max-width:100%;cursor:crosshair;touch-action:none;display:block"></canvas></div>
      <div class="modal-foot"><button class="btn" type="button" id="bl-undo">Desfazer</button><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="bl-save" type="button" disabled>Salvar foto</button></div>`, true);
    const c = $('#bl-c'); const ctx = c.getContext('2d'); const img = new Image(); img.crossOrigin = 'anonymous';
    const rects = []; let start = null; let cur = null;
    const draw = () => {
      ctx.filter = 'none'; ctx.drawImage(img, 0, 0);
      for (const r of rects) {
        ctx.save(); ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
        ctx.filter = `blur(${Math.max(12, Math.round(c.width / 60))}px)`; ctx.drawImage(img, 0, 0); ctx.restore();
      }
      ctx.filter = 'none';
      if (cur) { ctx.strokeStyle = '#efa91c'; ctx.lineWidth = Math.max(3, c.width / 300); ctx.strokeRect(cur.x, cur.y, cur.w, cur.h); }
      $('#bl-save').disabled = !rects.length;
    };
    img.onload = () => { c.width = img.naturalWidth; c.height = img.naturalHeight; draw(); };
    img.src = photo.url + (photo.url.includes('?') ? '&' : '?') + 'cors=1';
    const pos = (e) => { const r = c.getBoundingClientRect(); const t = e.touches?.[0] || e; return { x: (t.clientX - r.left) * (c.width / r.width), y: (t.clientY - r.top) * (c.height / r.height) }; };
    const down = (e) => { e.preventDefault(); start = pos(e); };
    const move = (e) => { if (!start) return; e.preventDefault(); const p = pos(e); cur = { x: Math.min(start.x, p.x), y: Math.min(start.y, p.y), w: Math.abs(p.x - start.x), h: Math.abs(p.y - start.y) }; draw(); };
    const up = () => { if (cur && cur.w > 8 && cur.h > 8) rects.push(cur); start = null; cur = null; draw(); };
    c.addEventListener('mousedown', down); c.addEventListener('mousemove', move); window.addEventListener('mouseup', up, { once: false });
    c.addEventListener('touchstart', down, { passive: false }); c.addEventListener('touchmove', move, { passive: false }); c.addEventListener('touchend', up);
    $('#bl-undo').onclick = () => { rects.pop(); draw(); };
    $('#bl-save').onclick = async () => {
      $('#bl-save').disabled = true; $('#bl-save').textContent = 'Salvando…';
      try {
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
        const fd = new FormData(); fd.append('foto', blob, 'foto.jpg');
        const v = await api('PUT', `/api/vehicles/${d.id}/photos/${photo.id}/file`, fd);
        d.photos = v.photos; closeModal(); X.render(); toast('Foto salva com a área desfocada');
      } catch (e) { toast(e.message, 6000); $('#bl-save').disabled = false; $('#bl-save').textContent = 'Salvar foto'; }
    };
  }

  /* ======================= Estoque: carro parado, menu e atalhos ======================= */
  function enhanceStock() {
    const V = S.vehicles;
    const parados = V.filter((v) => v.parado);
    const head = $('.head');
    if (head && !$('#stockTools')) {
      head.querySelector('.btn.primary')?.insertAdjacentHTML('beforebegin', `<div class="btnrow" id="stockTools" style="gap:6px;flex-wrap:wrap">
        ${can('cadastrar') ? '<button class="btn" type="button" id="goAval" title="Cadastrar um carro que ainda está em avaliação (compra ou troca)">+ Avaliação</button><button class="btn" type="button" id="goImport">Importar planilha</button>' : ''}
        ${can('cadastrar') && S.me.user.is_admin ? '<button class="btn" type="button" id="goDoRepasse" title="Trazer para o estoque um carro da Fila ou em circulação no GiroAuto Repasse">Do Repasse</button>' : ''}
        <a class="btn" href="/tv/${esc(S.me.store.slug)}" target="_blank" rel="noopener" title="Abra no computador ligado à TV ou monitor da loja">Painel TV</a>
        <a class="btn" id="goVitrine" href="${esc(S.me.vitrine_url || `/v/${S.me.store.slug}`)}" target="_blank" rel="noopener" title="Site público da loja com os carros disponíveis: é o link para mandar aos clientes">Vitrine da loja</a></div>`);
      $('#goImport') && ($('#goImport').onclick = () => X.go('importar'));
      $('#goAval') && ($('#goAval').onclick = () => { S.draft = null; X._novoAval = true; X.go('novo'); });
      $('#goQuick') && ($('#goQuick').onclick = () => X.go('rapido'));
      $('#goDoRepasse') && ($('#goDoRepasse').onclick = () => X.doRepasseModal());
      if (head.querySelector('#stockTools')) head.style.flexWrap = 'wrap';
    }
    // Filtro por propriedade (loja, consignado…) e origem da compra.
    if ($('.list') && !$('#stFiltro')) {
      const O = S.me.options;
      $('.list').insertAdjacentHTML('beforebegin', `<div class="btnrow" style="margin:0 0 8px;align-items:center"><label for="stFiltro" class="sub">Mostrar:</label><select id="stFiltro" style="width:auto"><option value="">Todas as propriedades e origens</option><optgroup label="Propriedade">${(O.propriedade || []).map((p) => `<option value="p:${p.key}" ${STF === 'p:' + p.key ? 'selected' : ''}>${esc(p.label.split(' (')[0])}</option>`).join('')}</optgroup><optgroup label="Origem da compra">${(O.origem || []).map((p) => `<option value="o:${p.key}" ${STF === 'o:' + p.key ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}<option value="o:" ${STF === 'o:' ? 'selected' : ''}>Origem não informada</option></optgroup></select><span class="sub" id="stFiltroN"></span></div>`);
      $('#stFiltro').onchange = () => { STF = $('#stFiltro').value; aplicarFiltroEstoque(); };
    }
    aplicarFiltroEstoque();
    if (parados.length && !$('#stalled')) {
      $('.strip')?.insertAdjacentHTML('beforebegin', `<div class="warnbox conn-row" id="stalled"><span><b>${parados.length} ${parados.length === 1 ? 'carro parado' : 'carros parados'}</b> há ${S.vehicles[0]?.parado_dias || 25} dias ou mais. Uma oferta com o preço de ocasião ajuda a girar.</span><button class="btn sm" type="button" id="stalledList">Ver e sugerir ofertas</button></div>`);
      $('#stalledList').onclick = () => stalledModal(parados);
    }
    // Selos e menu "Mais" em cada linha
    $$('.list .row').forEach((row) => {
      const id = Number(row.querySelector('[data-id]')?.dataset.id);
      const v = V.find((x) => x.id === id); if (!v || row.dataset.v2) return;
      row.dataset.v2 = '1';
      const st = row.querySelector('.state');
      if (st) {
        if (v.status !== 'vendido' && v.preparacao?.total) st.insertAdjacentHTML('beforeend', prepPill(v));
        if (v.parado) st.insertAdjacentHTML('beforeend', `<button class="pill p-warn badge-btn" type="button" data-parado="${v.id}" title="Sugerir oferta">Parado ${v.dias_estoque} dias</button>`);
        if (v.local_status && v.local_status !== 'patio') {
          const txt = `${esc(v.local_label)}${v.local_parceiro ? ': ' + esc(v.local_parceiro.nome) : ''}`;
          const dias = `<span class="pill ${v.local_previsao && v.local_previsao < today() ? 'p-bad' : 'p-muted'}" title="${v.local_previsao ? 'Previsão: ' + fmtDate(v.local_previsao) : ''}">${v.local_dias ? `há ${v.local_dias} ${v.local_dias === 1 ? 'dia' : 'dias'}` : 'desde hoje'}</span>`;
          st.insertAdjacentHTML('beforeend', v.followup_url
            ? `<a class="pill p-info pill-link" href="${esc(v.followup_url)}" target="_blank" rel="noopener" title="Pedir o andamento do serviço pelo WhatsApp">💬 ${txt}</a>${dias}`
            : `<span class="pill p-info" title="Cadastre o WhatsApp do parceiro para pedir o andamento com um clique">${txt}</span>${dias}`);
        }
        if (v.status === 'vendido' && !v.doc_concluido) st.insertAdjacentHTML('beforeend', `<button class="pill p-warn badge-btn" type="button" data-docgo="${v.id}" title="Acompanhar em Gestão > Documentação">Doc: ${esc(v.doc_status_label)}</button>`);
        if (v.proprietario_tipo && v.proprietario_tipo !== 'proprio') {
          const lab = esc((S.me.options.propriedade.find((p) => p.key === v.proprietario_tipo)?.label || '').split(' (')[0]);
          const wa = waLink(v.proprietario_tel, `Olá${v.proprietario_nome ? ' ' + v.proprietario_nome.split(' ')[0] : ''}, aqui é da ${S.me.store.name}. Passando para falar sobre o seu ${v.marca} ${v.modelo}${v.placa ? ` (placa ${v.placa})` : ''}.`);
          st.insertAdjacentHTML('beforeend', wa ? `<a class="pill p-muted pill-link" href="${esc(wa)}" target="_blank" rel="noopener" title="WhatsApp de ${esc(v.proprietario_nome || 'proprietário')}">💬 ${lab}${v.proprietario_nome ? ': ' + esc(v.proprietario_nome.split(' ')[0]) : ''}</a>` : `<span class="pill p-muted" title="Cadastre o telefone do proprietário para chamar com um clique">${lab}</span>`);
        }
      }
      const acts = row.querySelector('.actions');
      if (acts) acts.insertAdjacentHTML('beforeend', `<button class="btn sm ghost" type="button" data-more="${v.id}" aria-label="Mais opções">Mais ▾</button>`);
    });
    // Esconde ações sem permissão (o servidor também bloqueia)
    const need = { publicar: 'publicar', republicar: 'publicar', divulgar: 'publicar', vendido: 'vender', excluir: 'excluir', duplicar: 'cadastrar', editar: 'cadastrar' };
    $$('.list [data-act]').forEach((b) => { if (need[b.dataset.act] && !can(need[b.dataset.act])) b.hidden = true; });
    $$('[data-docgo]').forEach((b) => { b.onclick = () => { gTab = 'docs'; X.go('gestao'); }; });
    if (can('vender') || can('gestao')) pendBadges();
    $$('[data-parado]').forEach((b) => { b.onclick = () => offerModal(V.find((x) => x.id === Number(b.dataset.parado))); });
    $$('[data-more]').forEach((b) => { b.onclick = (e) => moreMenu(V.find((x) => x.id === Number(b.dataset.more)), e.currentTarget); });
  }

  let STF = '';
  function aplicarFiltroEstoque() {
    let n = 0; let t = 0;
    $$('.list .row').forEach((row) => {
      const id = Number(row.querySelector('[data-id]')?.dataset.id);
      const v = S.vehicles.find((x) => x.id === id); if (!v) return;
      const [k, val] = STF ? STF.split(':') : ['', ''];
      const ok = !STF || (k === 'p' ? (v.proprietario_tipo || 'proprio') === val : (v.compra_origem || '') === val);
      row.hidden = !ok; t++; if (ok) n++;
    });
    if ($('#stFiltroN')) $('#stFiltroN').textContent = STF ? `${n} de ${t}` : '';
  }
  function moreMenu(v, anchor) {
    $('#moreMenu')?.remove();
    const items = [
      ['print-cor', 'Imprimir folha A4 (colorida)'], ['print-pb', 'Imprimir folha A4 (preto e branco)'], ['qr', 'QR code do carro'],
      can('precos') && v.status !== 'vendido' && ['offer', 'Criar oferta (preço de ocasião)'],
      can('parceiros') && v.status !== 'vendido' && ['loc', 'Localização (oficina, funilaria…)'],
      can('financeiro') && ['fin', 'Custos e margem'],
      can('vender') && v.status === 'vendido' && ['sale', 'Dados da venda'],
      can('publicar') && v.status !== 'vendido' && ['repasse', 'Enviar para grupo de repasse'],
      (can('vender') || can('gestao')) && ['pend', 'Registrar pendência (multa, IPVA…)'],
      ['ficha', 'Ficha rápida do veículo'],
      (can('cadastrar') || can('publicar')) && v.status !== 'vendido' && ['fotos-ia', 'Ensaio de fotos com IA e arte'],
      can('publicar') && v.status !== 'vendido' && ['video', '🎬 Gerar vídeo (Reels, Stories, Status)'],
    ].filter(Boolean);
    const r = anchor.getBoundingClientRect();
    document.body.insertAdjacentHTML('beforeend', `<div class="menu" id="moreMenu" style="top:${r.bottom + window.scrollY + 4}px;left:${Math.max(8, r.right + window.scrollX - 260)}px">${items.map(([k, l]) => `<button type="button" data-mi="${k}">${esc(l)}</button>`).join('')}</div>`);
    const close = () => { $('#moreMenu')?.remove(); document.removeEventListener('click', away, true); };
    const away = (e) => { if (!e.target.closest('#moreMenu')) close(); };
    setTimeout(() => document.addEventListener('click', away, true), 0);
    $$('[data-mi]').forEach((b) => {
      b.onclick = () => {
        close();
        const k = b.dataset.mi;
        if (k === 'print-cor') window.open(`/imprimir/${v.id}?modo=cor`, '_blank');
        if (k === 'print-pb') window.open(`/imprimir/${v.id}?modo=pb`, '_blank');
        if (k === 'qr') qrModal(v);
        if (k === 'offer') offerModal(v);
        if (k === 'loc') locationModal(v);
        if (k === 'fin') financeModal(v.id);
        if (k === 'pend') pendModal(null, v.id, () => { if (S.view === 'estoque') X.render(); });
        if (k === 'sale') saleEditModal(v.id);
        if (k === 'repasse') X.repasseModal(v, (t) => { S.chanTab = t; $$(`[data-act="divulgar"][data-id="${v.id}"]`)[0]?.click(); });
        if (k === 'ficha') vehiclePop(v.id);
        if (k === 'fotos-ia') location.href = `/fotos#/carro/${v.id}`;
        if (k === 'video') videoModal(v);
      };
    });
  }

  /* ---------------- Gerar vídeo (v2.23) ---------------- */
  // Fotos com legenda, cartão final com preço e WhatsApp, e música da biblioteca ou enviada (com o trecho escolhido).
  async function videoModal(v) {
    modal('<div class="loading">Preparando…</div>', true);
    let d;
    try { d = await api('GET', `/api/vehicles/${v.id}/video`); } catch (e) { closeModal(); return toast(e.message, 7000); }
    const M = { tipo: 'padrao', id: d.padrao[0].id, file: '', inicio: 0, dur: 30, arquivo: null, url: d.padrao[0].url };
    const ouvir = new Audio(); let parar = null;
    const tocar = (url, ini = 0, seg = 15) => { clearTimeout(parar); try { ouvir.pause(); if (ouvir.src !== new URL(url, location.href).href) ouvir.src = url; ouvir.currentTime = ini; ouvir.play(); parar = setTimeout(() => ouvir.pause(), seg * 1000); } catch { /* sem áudio */ } };
    const musicaItem = (m, tipo) => `<label class="vd-mus"><input type="radio" name="vd-m" value="${tipo}:${esc(tipo === 'padrao' ? m.id : m.file)}" data-url="${esc(m.url)}" data-dur="${m.dur || 30}" ${tipo === 'padrao' && m.id === M.id ? 'checked' : ''}>
      <span><b>${esc(m.nome)}</b>${m.desc ? ` <span class="sub">${esc(m.desc)}</span>` : ''}</span>
      <button class="btn sm ghost" type="button" data-vdplay="${esc(m.url)}" title="Ouvir">▶</button>${tipo === 'loja' ? `<button class="btn sm ghost danger" type="button" data-vddel="${esc(m.file)}" title="Tirar da biblioteca">✕</button>` : ''}</label>`;
    modal(`<div id="vdBox"><h3>🎬 Vídeo do ${esc([v.marca, v.modelo, v.ano_modelo].filter(Boolean).join(' '))}</h3>
      <div id="vd-recentes"></div>
      <p class="sub" style="margin:0 0 10px">15 segundos, vertical (Reels, Stories e Status do WhatsApp). Marque as fotos (2 a 8, na ordem do anúncio) e ajuste as legendas.</p>
      <div class="vd-fotos">${d.fotos.map((f, i) => `<label class="vd-foto"><input type="checkbox" data-vdf="${i}" ${i < 6 ? 'checked' : ''}><img src="${esc(f.url)}?w=200" alt=""><input type="text" data-vdl="${i}" value="${esc(f.legenda)}" maxlength="40" placeholder="Legenda (opcional)"></label>`).join('')}</div>
      <div class="fields" style="margin-top:10px">
        <div class="f w4"><label for="vd-t">Título</label><input id="vd-t" value="${esc(d.titulo)}" maxlength="40"></div>
        <div class="f w2"><label for="vd-s">Subtítulo</label><input id="vd-s" value="${esc(d.sub)}" maxlength="50"></div>
        <div class="f w3"><label for="vd-w">WhatsApp no final</label><input id="vd-w" value="${esc(d.whatsapp)}" inputmode="tel" placeholder="5544999990000"></div>
      </div>
      <h4 style="margin:12px 0 6px">Música</h4>
      <div class="vd-musicas">${d.padrao.map((m) => musicaItem(m, 'padrao')).join('')}${d.loja.map((m) => musicaItem(m, 'loja')).join('')}
        <label class="vd-mus"><input type="radio" name="vd-m" value="upload"><span><b>Enviar uma música</b> <span class="sub">MP3, M4A ou WAV, até 25 MB</span></span></label></div>
      <div id="vd-up" hidden style="margin:8px 0">
        <input type="file" id="vd-arq" accept="audio/*,.mp3,.m4a,.wav,.aac,.ogg">
        <div class="sub" style="margin-top:4px">Músicas comerciais podem ser silenciadas ou bloqueadas pelo Instagram e pelo Facebook (direitos autorais). As da biblioteca do GiroAuto são de uso livre.</div>
        <label class="chip" style="margin-top:6px"><input type="checkbox" id="vd-salvar" checked> Guardar o trecho na biblioteca da loja</label>
        <input id="vd-nome" placeholder="Nome da música (para a biblioteca)" maxlength="60" style="margin-top:6px">
      </div>
      <div class="vd-trecho"><label for="vd-ini">Início do trecho: <b id="vd-ini-t">0:00</b></label>
        <input type="range" id="vd-ini" min="0" max="15" step="0.5" value="0"><button class="btn sm" type="button" id="vd-ouvir">▶ Ouvir os 15 s</button></div>
      <div class="err" id="vdErr" hidden></div>
      <div id="vd-res"></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button><button class="btn primary" id="vd-go" type="button">Gerar vídeo</button></div></div>`, true);
    const fmtT = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
    const ajustaTrecho = (dur) => { M.dur = dur; const r = $('#vd-ini'); r.max = Math.max(0, Math.floor((dur - 15) * 2) / 2); if (Number(r.value) > Number(r.max)) r.value = r.max; $('#vd-ini-t').textContent = fmtT(Number(r.value)); };
    $('#vd-ini').oninput = () => { $('#vd-ini-t').textContent = fmtT(Number($('#vd-ini').value)); };
    $('#vd-ouvir').onclick = () => { if (M.url) tocar(M.url, Number($('#vd-ini').value)); else toast('Escolha a música.'); };
    $$('[data-vdplay]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); tocar(b.dataset.vdplay, 0, 30); }; });
    $$('[data-vddel]').forEach((b) => { b.onclick = (e) => { e.preventDefault(); confirmBox('Tirar a música da biblioteca?', 'Os vídeos já gerados não mudam.', 'Tirar', async () => { await api('DELETE', `/api/videos/musicas/${b.dataset.vddel}`); b.closest('.vd-mus').remove(); }, true); }; });
    $$('[name="vd-m"]').forEach((r) => { r.onchange = () => {
      const [tipo, val] = r.value.split(':'); M.tipo = tipo; $('#vd-up').hidden = tipo !== 'upload';
      if (tipo === 'padrao') { M.id = val; M.url = r.dataset.url; ajustaTrecho(Number(r.dataset.dur) || 30); }
      if (tipo === 'loja') { M.file = val; M.url = r.dataset.url; ajustaTrecho(Number(r.dataset.dur) || 30); }
      if (tipo === 'upload') { M.url = M.arquivo ? URL.createObjectURL(M.arquivo) : ''; }
    }; });
    $('#vd-arq').onchange = () => {
      const f = $('#vd-arq').files[0]; if (!f) return;
      if (f.size > 25 * 1024 * 1024) { $('#vd-arq').value = ''; return toast('Arquivo maior que 25 MB.'); }
      M.arquivo = f; M.url = URL.createObjectURL(f); if (!$('#vd-nome').value) $('#vd-nome').value = f.name.replace(/\.\w+$/, '');
      const a = new Audio(M.url); a.onloadedmetadata = () => ajustaTrecho(a.duration || 30);
    };
    $('#vd-go').onclick = async () => {
      const fotos = $$('[data-vdf]').filter((c) => c.checked).map((c) => ({ file: d.fotos[Number(c.dataset.vdf)].file, legenda: $(`[data-vdl="${c.dataset.vdf}"]`).value }));
      const err = $('#vdErr'); err.hidden = true;
      if (fotos.length < 2 || fotos.length > 8) { err.textContent = 'Marque de 2 a 8 fotos.'; err.hidden = false; return; }
      if (M.tipo === 'upload' && !M.arquivo) { err.textContent = 'Escolha o arquivo da música.'; err.hidden = false; return; }
      const dados = { fotos, titulo: $('#vd-t').value, sub: $('#vd-s').value, whatsapp: $('#vd-w').value, salvar_musica: M.tipo === 'upload' && $('#vd-salvar').checked, nome_musica: $('#vd-nome').value,
        musica: { tipo: M.tipo, id: M.id, file: M.file, inicio: Number($('#vd-ini').value) } };
      ouvir.pause(); $('#vd-go').disabled = true;
      let job;
      try {
        if (M.tipo === 'upload') { const fd = new FormData(); fd.append('dados', JSON.stringify(dados)); fd.append('musica', M.arquivo, M.arquivo.name); job = await api('POST', `/api/vehicles/${v.id}/video`, fd); }
        else job = await api('POST', `/api/vehicles/${v.id}/video`, dados);
      } catch (e) { err.textContent = e.message; err.hidden = false; $('#vd-go').disabled = false; return; }
      const res = $('#vd-res');
      const barra = (s) => `<div class="vd-prog"><div style="width:${s.progresso}%"></div></div><div class="sub">${esc(s.status === 'na_fila' ? `Na fila${s.posicao > 1 ? ` (${s.posicao}º)` : ''}…` : s.etapa)} · ${s.progresso}% — pode levar alguns minutos; dá para fechar e continuar usando o GiroAuto.</div>`;
      res.innerHTML = barra(job);
      for (;;) {
        await new Promise((r) => setTimeout(r, 2500));
        if (!$('#vd-res')) { toast('O vídeo continua sendo gerado. Aviso quando ficar pronto.'); videoVigiar(job.id, v); return; }
        let s; try { s = await api('GET', `/api/videos/${job.id}`); } catch (e) { res.innerHTML = `<div class="err">${esc(e.message)}</div>`; break; }
        if (s.status === 'erro') { res.innerHTML = `<div class="err">${esc(s.erro)}</div>`; break; }
        if (s.status !== 'pronto') { res.innerHTML = barra(s); continue; }
        res.innerHTML = `<div class="okbox" style="margin-top:10px">Vídeo pronto.</div><video class="vd-video" src="${esc(s.url)}" controls playsinline></video>
          <div class="btnrow" style="margin-top:8px"><a class="btn primary" href="${esc(s.url)}?baixar=1" download>Baixar vídeo</a>${navigator.canShare ? '<button class="btn" type="button" id="vd-share">Compartilhar</button>' : ''}</div>`;
        const sh = $('#vd-share');
        if (sh) sh.onclick = async () => {
          try { const blob = await (await fetch(s.url)).blob(); const file = new File([blob], `${[v.marca, v.modelo, v.ano_modelo].filter(Boolean).join('-')}.mp4`, { type: 'video/mp4' });
            if (navigator.canShare({ files: [file] })) await navigator.share({ files: [file] }); else toast('Este aparelho não compartilha vídeos daqui: use Baixar.'); } catch { /* cancelado */ }
        };
        break;
      }
      if ($('#vd-go')) $('#vd-go').disabled = false;
    };
    ajustaTrecho(d.padrao[0].dur || 30);
    // v2.23.2: vídeos deste carro gerados nas últimas horas (para achar depois de fechar a janela)
    api('GET', `/api/vehicles/${v.id}/videos`).then((lista) => {
      if (!lista.length || !$('#vd-recentes')) return;
      $('#vd-recentes').innerHTML = `<div class="vd-rec"><b>Vídeos deste carro</b>${lista.map((x) => `<div class="vd-rec-i"><span>${new Date(x.criado).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
        <span class="sub">${x.status === 'pronto' ? 'Pronto' : x.status === 'erro' ? `Erro: ${esc(x.erro)}` : `${esc(x.etapa)} · ${x.progresso}%`}</span>
        ${x.url ? `<a class="btn sm" href="${esc(x.url)}" target="_blank" rel="noopener">Ver</a><a class="btn sm primary" href="${esc(x.url)}?baixar=1" download>Baixar</a>` : ''}</div>`).join('')}
        <div class="sub">Os vídeos ficam disponíveis por 6 horas (ou até o servidor reiniciar).</div></div>`;
    }).catch(() => {});
  }
  // Janela fechada com o vídeo em andamento: acompanha em segundo plano e avisa quando ficar pronto.
  async function videoVigiar(id, v) {
    for (let i = 0; i < 240; i++) {
      await new Promise((r) => setTimeout(r, 5000));
      let s; try { s = await api('GET', `/api/videos/${id}`); } catch { return; }
      if (s.status === 'erro') return toast(`Vídeo do ${v.modelo}: ${s.erro}`, 9000);
      if (s.status === 'pronto') return toast(`🎬 Vídeo do ${v.marca} ${v.modelo} pronto: menu ⋯ do carro > Gerar vídeo > Vídeos deste carro.`, 12000);
    }
  }

  function qrModal(v) {
    const url = `${location.origin}/v/${S.me.store.slug}/${v.id}`;
    modal(`<h3>QR code: ${esc(v.marca)} ${esc(v.modelo)}</h3><p>Leva à página do carro na vitrine, com fotos, preço e botão de WhatsApp.</p>
      <div style="text-align:center"><img src="/qr/${esc(S.me.store.slug)}/${v.id}.png" alt="QR code" style="width:240px;height:240px;border-radius:8px;background:#fff"></div>
      <div class="cfields"><div class="cf"><span class="k">Endereço</span><span class="v" style="font-size:12.5px;word-break:break-all">${esc(url)}</span><button class="btn sm" type="button" id="qrCp">Copiar</button></div></div>
      <div class="modal-foot"><a class="btn" href="/qr/${esc(S.me.store.slug)}/${v.id}.png" download="qr-${esc(v.modelo)}.png">Baixar imagem</a><button class="btn" type="button" onclick="window.open('/imprimir/${v.id}?modo=cor','_blank')">Folha A4</button><button class="btn primary" data-close type="button">Fechar</button></div>`);
    $('#qrCp').onclick = (e) => X.copyText(url, e.target);
  }

  function stalledModal(list) {
    modal(`<h3>Carros parados</h3><p>Há ${list[0]?.parado_dias || 25} dias ou mais no estoque. Crie uma oferta com um clique e republique com o preço de ocasião.</p>
      <div class="cfields">${list.sort((a, b) => b.dias_estoque - a.dias_estoque).map((v) => `<div class="cf"><span class="k">${esc(v.marca)} ${esc(v.modelo)}<br><span class="sub">${v.dias_estoque} dias</span></span><span class="v">${brl(v.preco_anuncio)}${v.fipe ? `<br><span class="sub">FIPE ${brl(v.fipe)} · ${v.fipe_diff_pct > 0 ? '+' : ''}${String(v.fipe_diff_pct).replace('.', ',')}%</span>` : ''}${v.oferta_ativa ? '<br><span class="pill p-warn">em oferta</span>' : ''}</span><button class="btn sm primary" type="button" data-of="${v.id}">Sugerir oferta</button></div>`).join('')}</div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button></div>`, true);
    $$('[data-of]').forEach((b) => { b.onclick = () => offerModal(list.find((v) => v.id === Number(b.dataset.of))); });
  }

  async function offerModal(v) {
    if (!can('precos')) return toast('Seu usuário não pode alterar preços. Peça ao administrador da loja.');
    let s;
    try { s = await api('GET', `/api/vehicles/${v.id}/offer-suggestion`); } catch (e) { return toast(e.message); }
    const opts = [s.sugestao, Math.floor((s.preco * 0.95 + 100) / 1000) * 1000 - 100, Math.floor((s.preco * 0.9 + 100) / 1000) * 1000 - 100].filter((x, i, a) => x > 0 && x < s.preco && a.indexOf(x) === i);
    modal(`<h3>Oferta: ${esc(v.marca)} ${esc(v.modelo)}</h3>
      <p>${s.dias} dias no estoque · preço ${brl(s.preco)}${s.fipe ? ` · FIPE ${brl(s.fipe)} (${s.fipe_diff_pct > 0 ? '+' : ''}${String(s.fipe_diff_pct).replace('.', ',')}%)` : ''}.</p>
      <div class="chips">${opts.map((o, i) => `<button class="chip" type="button" data-op="${o}" aria-pressed="${i === 0}">${brl(o)}${i === 0 ? ' · sugerida' : ''}</button>`).join('')}</div>
      <div class="f"><label for="of-v">Preço de oferta (R$)</label><input id="of-v" inputmode="numeric" value="${opts[0] || ''}"></div>
      <p class="note">A arte, a legenda, o catálogo e o próximo preenchimento do Marketplace passam a usar a oferta, com o preço normal riscado.</p>
      <div class="err" id="of-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="of-ok" type="button">Criar oferta${s.publicado && can('publicar') ? ' e republicar' : ''}</button></div>`);
    $$('[data-op]').forEach((b) => { b.onclick = () => { $('#of-v').value = b.dataset.op; $$('[data-op]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }; });
    $('#of-ok').onclick = async () => {
      $('#of-ok').disabled = true;
      try {
        await api('POST', `/api/vehicles/${v.id}/offer`, { preco_oferta: num($('#of-v').value) });
        if (s.publicado && can('publicar')) {
          if (X.manualMode()) { closeModal(); await X.loadVehicles(); X.render(); toast('Oferta criada. Agora republique pelo assistente (botão Republicar com oferta).', 7000); return; }
          await api('POST', `/api/vehicles/${v.id}/republish`, { force: true }).catch(() => {});
          toast('Oferta criada e republicação na fila da extensão.', 6000);
        } else toast('Oferta criada');
        closeModal(); await X.loadVehicles(); X.render();
      } catch (e) { $('#of-err').textContent = e.message; $('#of-err').hidden = false; $('#of-ok').disabled = false; }
    };
  }

  /* ======================= Localização e parceiros ======================= */
  let PARTNERS = null;
  async function loadPartners(force) { if (!PARTNERS || force) PARTNERS = await api('GET', '/api/partners'); return PARTNERS; }

  async function locationModal(v) {
    const P = await loadPartners(true);
    const locais = Object.entries(P.locais);
    modal(`<h3>Onde está o ${esc(v.marca)} ${esc(v.modelo)}?</h3>
      <div class="fields">
        <div class="f w3"><label for="lc-st">Situação</label><select id="lc-st">${opt(locais, v.local_status || 'patio')}</select></div>
        <div class="f w3" id="lc-pbox"><label for="lc-p">Parceiro</label><select id="lc-p"><option value="">Selecione</option>${P.partners.map((p) => `<option value="${p.id}" ${p.id === v.local_parceiro?.id ? 'selected' : ''}>${esc(p.nome)} (${esc(p.tipo_label)})</option>`).join('')}</select><span class="hint"><button class="linkbtn" type="button" id="lc-pn">+ Cadastrar parceiro</button></span></div>
        <div class="f w3" id="lc-prev"><label for="lc-d">Previsão de retorno</label><input id="lc-d" type="date" value="${esc(v.local_previsao || '')}"></div>
        <div class="f w6"><label for="lc-o">Serviço / observação</label><input id="lc-o" value="${esc(v.local_obs || '')}" placeholder="Ex.: troca de embreagem, polimento"></div>
      </div>
      <div id="lc-new"></div>
      <div class="err" id="lc-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="lc-ok" type="button">Salvar</button></div>`);
    const sync = () => { const p = $('#lc-st').value === 'patio'; $('#lc-pbox').hidden = p; $('#lc-prev').hidden = p; if (p) $('#lc-new').innerHTML = ''; };
    $('#lc-st').onchange = sync; sync();
    $('#lc-pn').onclick = () => partnerInline($('#lc-p'), $('#lc-new'), $('#lc-st').value);
    $('#lc-ok').onclick = async () => {
      try {
        await api('PUT', `/api/vehicles/${v.id}/location`, { status: $('#lc-st').value, parceiro_id: $('#lc-p').value, previsao: $('#lc-d').value, obs: $('#lc-o').value });
        closeModal(); await X.loadVehicles(); X.render(); toast('Localização atualizada');
      } catch (e) { $('#lc-err').textContent = e.message; $('#lc-err').hidden = false; }
    };
  }

  function partnerForm(p = {}) {
    const P = PARTNERS;
    modal(`<h3>${p.id ? 'Editar parceiro' : 'Novo parceiro'}</h3>
      <div class="fields">
        <div class="f w3"><label for="pt-n">Nome</label><input id="pt-n" value="${esc(p.nome || '')}" placeholder="Oficina do Zé"></div>
        <div class="f w3"><label for="pt-t">Tipo</label><select id="pt-t">${opt(Object.entries(P.tipos), p.tipo || 'oficina')}</select></div>
        <div class="f w3"><label for="pt-c">Contato</label><input id="pt-c" value="${esc(p.contato || '')}" placeholder="José"></div>
        <div class="f w3"><label for="pt-w">WhatsApp</label><input id="pt-w" value="${esc(p.whatsapp || '')}" inputmode="tel" placeholder="(44) 99999-0000"></div>
        <div class="f w6"><label for="pt-e">Endereço</label><input id="pt-e" value="${esc(p.endereco || '')}"></div>
        <div class="f w6"><label for="pt-o">Observações</label><input id="pt-o" value="${esc(p.obs || '')}" placeholder="Horário, forma de pagamento…"></div>
      </div>
      <div class="err" id="pt-err" hidden></div>
      <div class="modal-foot">${p.id ? '<button class="btn ghost danger" type="button" id="pt-off">Desativar</button>' : ''}<button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="pt-ok" type="button">Salvar</button></div>`);
    const body = () => ({ nome: $('#pt-n').value, tipo: $('#pt-t').value, contato: $('#pt-c').value, whatsapp: $('#pt-w').value, endereco: $('#pt-e').value, obs: $('#pt-o').value });
    $('#pt-ok').onclick = async () => {
      try { const r = await api(p.id ? 'PUT' : 'POST', p.id ? `/api/partners/${p.id}` : '/api/partners', body()); PARTNERS = { ...PARTNERS, partners: r.partners }; closeModal(); X.render(); }
      catch (e) { $('#pt-err').textContent = e.message; $('#pt-err').hidden = false; }
    };
    if ($('#pt-off')) $('#pt-off').onclick = async () => { await api('PUT', `/api/partners/${p.id}`, { ...body(), active: false }); await loadPartners(true); closeModal(); X.render(); };
  }

  /* ======================= Venda (v2.1) ======================= */
  const DOC_INICIAL = [['outro', 'Outro'], ['pendente', 'Aguardando preenchimento'], ['preenchido', 'ATPV-e preenchido'], ['assinado', 'Assinado']];
  function saleFieldsHtml(v, sellers, edit) {
    const val = (k, def = '') => esc(v[k] ?? def);
    const vend = v.venda_vendedor_id || S.me.user.id;
    const data = edit ? String(v.vendido_em || '').slice(0, 10) : today();
    const fin = can('financeiro');
    // Carros que podem ser a troca: os do estoque (não vendidos), exceto o próprio.
    const recente = (x) => x.vendido_em && Date.now() - Date.parse(String(x.vendido_em).replace(' ', 'T') + 'Z') <= 30 * 864e5;
    const trocas = S.vehicles.filter((x) => x.id !== v.id && (x.status !== 'vendido' || recente(x) || x.id === v.venda_troca_id));
    const on = (k) => (edit ? !!v[k] : false);
    const avistaOn = edit ? !!v.venda_entrada : true;
    const formaAv = /Dinheiro|Cart|PIX/.test(v.venda_pagamento || '') ? (v.venda_pagamento.match(/Dinheiro|Cartão|PIX/) || ['PIX'])[0] : 'PIX';
    return `<div class="fields">
        <div class="f"><label for="s-vv">Valor total da venda (R$)</label><input id="s-vv" inputmode="numeric" value="${edit ? val('venda_valor') : esc(v.preco_anuncio || '')}" style="font-size:18px"><span class="hint" id="s-soma"></span></div>
        <div class="f"><label for="s-dt">Data da venda</label><input id="s-dt" type="date" value="${esc(data)}" max="${today()}"></div>
        <div class="f"><label for="s-vs">Vendedor</label><select id="s-vs">${sellers.map((s) => `<option value="${s.id}" ${s.id === vend ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select></div>
        ${fin ? `<div class="f"><label for="s-cm">Comissão do vendedor (R$)</label><input id="s-cm" inputmode="numeric" value="${edit ? val('venda_comissao') : ''}"></div>` : ''}
      </div>
      <h4>Como foi pago <span class="sub">(marque uma ou mais partes)</span></h4>
      <div class="pay">
        <div class="payrow"><label class="check"><input type="checkbox" id="s-p-av" ${avistaOn ? 'checked' : ''}><div><b>À vista</b><span>PIX, dinheiro, cartão</span></div></label>
          <div class="fields pay-f" data-pf="av"><div class="f"><label for="s-en">Valor (R$)</label><input id="s-en" inputmode="numeric" value="${edit ? val('venda_entrada') : ''}"></div><div class="f"><label for="s-pg">Forma</label><select id="s-pg">${['PIX', 'Dinheiro', 'Cartão'].map((x) => `<option ${x === formaAv ? 'selected' : ''}>${x}</option>`).join('')}</select></div></div></div>
        <div class="payrow"><label class="check"><input type="checkbox" id="s-p-tr" ${on('venda_troca_valor') || on('venda_troca_id') ? 'checked' : ''}><div><b>Carro na troca</b><span>entra no estoque como compra</span></div></label>
          <div class="fields pay-f" data-pf="tr"><div class="f w3"><label for="s-tid">Qual carro</label><select id="s-tid"><option value="">Cadastrar agora…</option>${trocas.map((x) => `<option value="${x.id}" ${x.id === v.venda_troca_id ? 'selected' : ''}>${esc(x.marca)} ${esc(x.modelo)} ${esc(x.ano_modelo || '')} ${esc(x.placa || '')}${x.status === 'vendido' ? ' (vendido)' : ''}</option>`).join('')}</select></div>
            <div class="f"><label for="s-tv">Valor dado na troca (R$)</label><input id="s-tv" inputmode="numeric" value="${edit ? val('venda_troca_valor') : ''}"></div>
            <div class="f w6 s-tnew"><div class="fields"><div class="f"><label for="s-tm">Marca</label><input id="s-tm" placeholder="Ford"></div><div class="f"><label for="s-to">Modelo</label><input id="s-to" placeholder="Ecosport"></div><div class="f"><label for="s-ta">Ano</label><input id="s-ta" inputmode="numeric" maxlength="4"></div><div class="f"><label for="s-tp">Placa</label><input id="s-tp" maxlength="8" style="text-transform:uppercase"></div></div></div></div></div>
        <div class="payrow"><label class="check"><input type="checkbox" id="s-p-fi" ${on('venda_financiado') || /Financ/.test(v.venda_pagamento || '') ? 'checked' : ''}><div><b>Financiamento</b><span>banco, parcelas e retorno</span></div></label>
          <div class="fields pay-f" data-pf="fi"><div class="f"><label for="s-fi">Banco / financeira</label><input id="s-fi" value="${edit ? val('venda_financeira') : ''}" placeholder="BV, Santander…"></div>
            <div class="f"><label for="s-ff">Valor financiado (R$)</label><input id="s-ff" inputmode="numeric" value="${edit ? val('venda_financiado') || '' : ''}"></div>
            <div class="f"><label for="s-fp">Parcelas</label><input id="s-fp" inputmode="numeric" value="${edit && v.venda_fin_parcelas ? val('venda_fin_parcelas') : ''}" placeholder="48"></div>
            <div class="f"><label for="s-fv">Valor da parcela (R$)</label><input id="s-fv" inputmode="numeric" value="${edit && v.venda_fin_parcela ? val('venda_fin_parcela') : ''}"></div>
            ${fin ? `<div class="f"><label for="s-fr">Retorno da financeira (R$)</label><input id="s-fr" inputmode="numeric" value="${edit && v.venda_retorno ? val('venda_retorno') : ''}"><span class="hint">Entra na receita deste carro.</span></div>` : ''}</div></div>
        <div class="payrow"><label class="check"><input type="checkbox" id="s-p-bo" ${on('venda_boleto_qtd') ? 'checked' : ''}><div><b>Boleto / promissória</b><span>parcelado pela loja</span></div></label>
          <div class="fields pay-f" data-pf="bo"><div class="f"><label for="s-bq">Quantidade</label><input id="s-bq" inputmode="numeric" value="${edit && v.venda_boleto_qtd ? val('venda_boleto_qtd') : ''}"></div><div class="f"><label for="s-bv">Valor de cada (R$)</label><input id="s-bv" inputmode="numeric" value="${edit && v.venda_boleto_valor ? val('venda_boleto_valor') : ''}"></div></div></div>
      </div>
      <h4>Comprador</h4>
      <div class="fields">
        <div class="f w3"><label for="s-cn">Nome</label><input id="s-cn" value="${edit ? val('venda_comprador') : ''}"></div>
        <div class="f"><label for="s-cd">CPF / CNPJ</label><input id="s-cd" inputmode="numeric" value="${edit ? val('comprador_doc') : ''}"></div>
        <div class="f"><label for="s-ct">Telefone / WhatsApp</label><input id="s-ct" inputmode="tel" value="${edit ? val('comprador_tel') : ''}"></div>
      </div>
      ${edit ? '' : `<h4>Documento de transferência</h4>
      <div class="fields"><div class="f w6"><label for="s-ds">O documento de transferência (ATPV-e / recibo) já foi preenchido? Em que etapa está?</label><select id="s-ds">${opt(Object.entries(S.me.options.doc_status || {}).length ? Object.entries(S.me.options.doc_status) : DOC_INICIAL, 'pendente')}</select><span class="hint">Escolha a etapa em que o documento está. Depois, acompanhe em Gestão &gt; Documentação.</span></div>
        <div class="f w6" id="s-dob" hidden><label for="s-do">Observação sobre o documento</label><input id="s-do" placeholder="Ex.: comprador vai transferir em outra cidade; documento com o despachante"></div></div>`}
      <div class="fields"><div class="f w6"><label for="s-ob">Observações da venda</label><textarea id="s-ob" rows="2" placeholder="Garantia combinada, itens entregues, pendências…">${edit ? val('venda_obs') : ''}</textarea></div></div>
      <div class="calc" id="s-calc"></div>`;
  }
  const payOn = (k) => !!$(`#s-p-${k}`)?.checked;
  function salePartes() {
    const av = payOn('av') ? num($('#s-en').value) : 0;
    const tr = payOn('tr') ? num($('#s-tv').value) : 0;
    const fi = payOn('fi') ? num($('#s-ff').value) : 0;
    const bo = payOn('bo') ? num($('#s-bq').value) * num($('#s-bv').value) : 0;
    return { av, tr, fi, bo, total: av + tr + fi + bo };
  }
  function bindSaleFields(v) {
    // Na venda nova, o preço do anúncio é só sugestão: a soma das partes substitui. Em venda antiga sem partes, vale o total digitado.
    let manual = v.status === 'vendido' && !!num($('#s-vv').value) && !(v.venda_entrada || v.venda_troca_valor || v.venda_financiado || v.venda_boleto_qtd);
    $('#s-vv').addEventListener('input', () => { manual = true; });
    if ($('#s-ds') && $('#s-dob')) { const ds = () => { $('#s-dob').hidden = $('#s-ds').value !== 'outro'; }; $('#s-ds').addEventListener('change', ds); ds(); }
    const sync = () => {
      ['av', 'tr', 'fi', 'bo'].forEach((k) => { const box = $(`[data-pf="${k}"]`); if (box) box.hidden = !payOn(k); });
      if ($('.s-tnew')) $('.s-tnew').hidden = !payOn('tr') || !!$('#s-tid').value;
      const p = salePartes();
      if (p.total && (!manual || !num($('#s-vv').value))) { $('#s-vv').value = p.total; manual = false; }
      const total = num($('#s-vv').value);
      $('#s-soma').innerHTML = p.total ? `Soma das partes: <b>${brl(p.total)}</b>${p.total !== total ? ' <span class="neg">(diferente do total)</span>' : ''}` : '';
      const f = v.financeiro; const box = $('#s-calc');
      if (!box) return;
      if (!can('financeiro') || !f) { box.innerHTML = ''; return; }
      const venda = total;
      const consig = TERC.includes(v.proprietario_tipo);
      const base = baseOfVehicle(v, venda);
      if (!venda || !base) { box.innerHTML = `<p class="note">${base ? '' : `Sem ${consig ? 'margem/repasse' : 'valor de compra'} no cadastro: o lucro desta venda não será calculado até você informar.`}</p>`; return; }
      const imp = Math.round(venda * Number(S.me.store.impostos_pct || 0) / 100);
      const com = num($('#s-cm')?.value);
      const ret = payOn('fi') ? num($('#s-fr')?.value) : 0;
      const lucro = venda + ret - base - (f.custos_total || 0) - com - imp;
      const trocaNome = payOn('tr') ? ($('#s-tid').value ? $('#s-tid').selectedOptions[0].textContent.trim() : [$('#s-tm').value, $('#s-to').value].filter(Boolean).join(' ') || 'o carro da troca') : '';
      box.innerHTML = `<div class="cl tot ${lucro < 0 ? 'neg' : 'pos'}"><span>Lucro desta venda</span><b>${brl(lucro)} <small>${pct(Math.round((lucro / venda) * 1000) / 10)}% · ${consig ? 'repasse' : 'compra'} ${brl(base)} · custos ${brl(f.custos_total || 0)}${ret ? ` · retorno +${brl(ret)}` : ''}${com ? ` · comissão ${brl(com)}` : ''}${imp ? ` · impostos ${brl(imp)}` : ''}</small></b></div>
        ${p.tr ? `<p class="note">🔁 Venda com troca: entra ${brl(venda - p.tr)} agora${p.tr ? ` e ${esc(trocaNome)} entra no estoque como compra de ${brl(p.tr)}` : ''}. O lucro desta venda entra nos resultados agora; quando ${esc(trocaNome)} for vendido, só a diferença sobre ${brl(p.tr)} vira lucro (sem contar duas vezes).</p>` : ''}
        ${venda < (v.preco_anuncio || 0) ? `<p class="note">Desconto de ${brl(v.preco_anuncio - venda)} sobre o anúncio (${pct(Math.round((1 - venda / v.preco_anuncio) * 1000) / 10)}%).</p>` : ''}`;
    };
    $$('.pay input, .pay select, #s-vv, #s-cm').forEach((el) => el.addEventListener(el.tagName === 'SELECT' || el.type === 'checkbox' ? 'change' : 'input', sync));
    sync();
  }
  const saleBody = () => {
    const p = salePartes();
    const formas = [payOn('av') && $('#s-pg').value, payOn('tr') && 'Troca', payOn('fi') && 'Financiamento', payOn('bo') && 'Boleto'].filter(Boolean);
    const b = {
      venda_valor: num($('#s-vv').value), venda_data: $('#s-dt').value, venda_vendedor_id: $('#s-vs').value, venda_pagamento: formas.join(' + '),
      venda_entrada: p.av, venda_troca_valor: p.tr, venda_financiado: p.fi, venda_financeira: payOn('fi') ? $('#s-fi').value : '',
      venda_fin_parcelas: payOn('fi') ? num($('#s-fp').value) : 0, venda_fin_parcela: payOn('fi') ? num($('#s-fv').value) : 0,
      venda_boleto_qtd: payOn('bo') ? num($('#s-bq').value) : 0, venda_boleto_valor: payOn('bo') ? num($('#s-bv').value) : 0,
      venda_troca_id: payOn('tr') ? $('#s-tid').value || null : null,
      venda_comprador: $('#s-cn').value, comprador_doc: $('#s-cd').value, comprador_tel: $('#s-ct').value, venda_obs: $('#s-ob').value,
      ...($('#s-cm') ? { venda_comissao: num($('#s-cm').value) } : {}),
      ...($('#s-fr') ? { venda_retorno: payOn('fi') ? num($('#s-fr').value) : 0 } : {}),
    };
    if (payOn('tr') && !$('#s-tid').value && $('#s-tm').value.trim() && $('#s-to').value.trim()) b.troca_novo = { marca: $('#s-tm').value, modelo: $('#s-to').value, ano: $('#s-ta').value, placa: $('#s-tp').value };
    if (payOn('tr') && $('#s-tid').value) b.venda_troca_desc = $('#s-tid').selectedOptions[0].textContent.trim();
    return b;
  };
  X.sellModal = async (v, sold) => {
    const sellers = await api('GET', '/api/team/sellers').catch(() => [{ id: S.me.user.id, name: S.me.user.name }]);
    modal(`<h3>Vender ${esc(v.marca)} ${esc(v.modelo)} ${esc(v.versao || '')}</h3>
      <p>${v.status === 'publicado' ? 'A extensão vai excluir o anúncio do Marketplace. ' : ''}O veículo sai do catálogo na próxima sincronização. Só o valor é necessário; o resto pode ser completado depois.</p>
      ${saleFieldsHtml(v, sellers, false)}
      <div class="err" id="s-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="s-ok" type="button">Confirmar venda</button></div>`, true);
    bindSaleFields(v);
    $('#s-vv').focus();
    $('#s-ok').onclick = async () => {
      const b = { ...saleBody(), doc_status: $('#s-ds').value, doc_obs: $('#s-do')?.value || '' };
      if (b.doc_status === 'outro' && !b.doc_obs.trim()) { $('#s-err').textContent = 'Em "Outro", escreva a observação do documento.'; $('#s-err').hidden = false; $('#s-do')?.focus(); return; }
      if (!b.venda_valor) { $('#s-err').textContent = 'Informe o valor da venda.'; $('#s-err').hidden = false; return; }
      $('#s-ok').disabled = true; $('#s-ok').textContent = 'Salvando…';
      try { closeModal(); await sold(b); }
      catch (e) { toast(e.message, 7000); }
    };
  };
  async function saleEditModal(id) {
    await X.loadVehicles();
    const v = S.vehicles.find((x) => x.id === id); if (!v) return;
    const sellers = await api('GET', '/api/team/sellers').catch(() => []);
    modal(`<h3>Dados da venda: ${esc(v.marca)} ${esc(v.modelo)}</h3>
      ${saleFieldsHtml(v, sellers, true)}
      <div class="err" id="s-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="s-ok" type="button">Salvar</button></div>`, true);
    bindSaleFields(v);
    $('#s-ok').onclick = async () => {
      try { await api('PUT', `/api/vehicles/${id}/sale`, saleBody()); closeModal(); await X.loadVehicles(); X.render(); toast('Dados da venda salvos'); }
      catch (e) { $('#s-err').textContent = e.message; $('#s-err').hidden = false; }
    };
  }

  /* ======================= Custos e margem (modal, usado em Gestão e Resultados) ======================= */
  async function financeModal(id) {
    let F;
    try { [F] = await Promise.all([api('GET', `/api/vehicles/${id}/finance`), loadPartners()]); } catch (e) { return toast(e.message); }
    const v = F.vehicle; const f = F.finance;
    const consig = TERC.includes(v.proprietario_tipo);
    const lucro = (x, label) => (x ? `<div class="kpi"><span>${label}</span><b class="${x.liquido < 0 ? 'neg' : ''}">${brl(x.liquido)}</b><em>bruto ${brl(x.bruto)} · ${pct(x.margem_pct)}% de margem</em></div>` : '');
    const row = (c) => `<div class="cf"><span class="k">${esc(c.categoria_label)}${c.previsto ? ' <span class="pill p-warn">previsto</span>' : ''}<br><span class="sub">${fmtDate(c.data)}${c.parceiro_nome ? ' · ' + esc(c.parceiro_nome) : ''}</span></span><span class="v">${esc(c.descricao || '')}<br><b>${brl(c.valor)}</b></span><span class="btnrow" style="gap:4px">${c.previsto ? `<button class="btn sm" type="button" data-cf="${c.id}">Feito</button>` : ''}<button class="btn sm ghost" type="button" data-ce="${c.id}">Editar</button><button class="btn sm ghost danger" type="button" data-dc="${c.id}">Excluir</button></span></div>`;
    modal(`<span id="finModal" hidden></span><h3>Custos e margem: ${esc(v.marca)} ${esc(v.modelo)}</h3>
      <div class="kpis">${f.falta_base ? `<div class="kpi"><span>Lucro previsto</span><b class="warn">—</b><em>Informe ${consig ? 'a margem da loja (no cadastro) ou o repasse ao dono' : 'o valor de compra'} para calcular.</em></div>` : ''}${v.status !== 'vendido' ? lucro(f.previsto, `Lucro previsto (anúncio ${brl(v.preco_anuncio)})`) : ''}${lucro(f.real, `Lucro real (venda ${brl(f.real?.venda)})`)}<div class="kpi"><span>Custos</span><b>${brl(f.custos_total)}</b><em>${brl(f.custos_realizados)} feitos · ${brl(f.custos_previstos)} previstos</em></div></div>
      <h4>${consig ? 'Consignação' : 'Compra'}</h4>
      <div class="fields">
        ${consig ? `<div class="f"><label for="fn-rep">Repasse ao dono (R$)</label><input id="fn-rep" inputmode="numeric" value="${v.consig_repasse || ''}" placeholder="${margemTxt(v) ? `ou margem de ${margemTxt(v)}` : 'opcional'}"></div>` : `<div class="f"><label for="fn-cv">Valor de compra (R$)</label><input id="fn-cv" inputmode="numeric" value="${v.compra_valor || ''}"></div>`}
        <div class="f"><label for="fn-cd">Data da compra</label><input id="fn-cd" type="date" value="${esc(v.compra_data || String(v.created_at || '').slice(0, 10))}"></div>
        <div class="f"><label for="fn-or">Origem</label><select id="fn-or"><option value="">—</option>${(F.origens || []).map((o) => `<option value="${o.key}" ${o.key === v.compra_origem ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select></div>
        <div class="f"><label for="fn-cf">Comprado de</label><input id="fn-cf" value="${esc(v.compra_de || v.proprietario_nome || '')}"></div>
        <div class="f"><label for="fn-ct">WhatsApp de quem vendeu</label><input id="fn-ct" inputmode="tel" value="${esc(v.compra_de_tel || '')}"></div>
        <div class="f" style="align-self:end"><button class="btn" type="button" id="fn-save">Salvar</button></div>
      </div>
      ${v.status === 'vendido' && can('vender') ? `<div class="btnrow" style="margin-top:8px"><button class="btn" type="button" id="fn-sale">Editar dados da venda</button></div>` : ''}
      <h4>Preparação e custos (manutenção, documentação…)</h4>
      <div data-prepvid="${v.id}">${prepResumo(v.preparacao, true)}<div class="preplist">${(v.preparacao?.itens || []).map((i) => prepItemHtml(i, true)).join('') || '<p class="sub">Nenhum item lançado.</p>'}</div>
      ${prepAddHtml(true)}</div>
      ${F.impostos_pct ? `<p class="note">O lucro líquido desconta ${pct(F.impostos_pct)}% de impostos sobre a venda e a comissão do vendedor (ajuste em Configurações &gt; Gestão).</p>` : '<p class="note">Para descontar impostos sobre a venda no lucro líquido, informe o percentual em Configurações &gt; Gestão.</p>'}
      <div class="err" id="fn-err" hidden></div>
      <div class="modal-foot"><button class="btn primary" type="button" id="fn-close">Fechar</button></div>`, true);
    const err = (m) => { $('#fn-err').textContent = m; $('#fn-err').hidden = false; };
    $('#fn-close').onclick = () => { closeModal(); if (['gestao', 'resultados'].includes(S.view)) X.render(); };
    $('#fn-save').onclick = async () => {
      const b = { compra_data: $('#fn-cd').value, compra_de: $('#fn-cf').value, compra_de_tel: $('#fn-ct').value, compra_origem: $('#fn-or').value };
      if ($('#fn-cv')) b.compra_valor = $('#fn-cv').value; else b.consig_repasse = $('#fn-rep').value;
      try { await api('PUT', `/api/vehicles/${id}/finance`, b); await X.loadVehicles(); toast('Valores salvos'); financeModal(id); } catch (e) { err(e.message); }
    };
    if ($('#fn-sale')) $('#fn-sale').onclick = () => saleEditModal(id);
    prepAddBind(id);
  }

  /* ======================= Documentação de transferência ======================= */
  async function docModal(item, refresh) {
    const hist = await api('GET', `/api/vehicles/${item.id}/doc`).catch(() => []);
    const st = Object.entries(S.me.options.doc_status || {});
    modal(`<h3>Documento: ${esc(item.titulo)}</h3>
      <p>${item.placa ? `Placa ${esc(item.placa)} · ` : ''}vendido em ${fmtDate(item.vendido_em)} (${item.dias} dias)${item.comprador ? ` · comprador ${esc(item.comprador)}` : ''}</p>
      <div class="fields">
        <div class="f w3"><label for="dc-s">Etapa</label><select id="dc-s">${opt(st, item.status)}</select></div>
        <div class="f" id="dc-eb"><label for="dc-e">Entregue em</label><input id="dc-e" type="date" value="${esc(item.entrega || today())}"></div>
        <div class="f w6"><label for="dc-o" id="dc-ol">Observação</label><input id="dc-o" value="${item.status === 'outro' ? esc(item.obs || '') : ''}" placeholder="Ex.: aguardando assinatura do comprador"></div>
      </div>
      <h4>Histórico</h4>
      <div class="timeline">${hist.length ? hist.map((h) => `<div><b>${esc(h.status_label)}</b> <span class="sub">${fmtDate(h.created_at)}${h.user_name ? ' · ' + esc(h.user_name) : ''}</span>${h.obs ? `<br>${esc(h.obs)}` : ''}</div>`).join('') : '<p class="sub">Sem registros.</p>'}</div>
      <div class="err" id="dc-err" hidden></div>
      <div class="modal-foot">${item.wa_url ? `<a class="btn" href="${esc(item.wa_url)}" target="_blank" rel="noopener">Avisar comprador (WhatsApp)</a>` : ''}<button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="dc-ok" type="button">Atualizar</button></div>`, true);
    const sync = () => {
      $('#dc-eb').hidden = $('#dc-s').value !== 'entregue';
      const outro = $('#dc-s').value === 'outro';
      $('#dc-ol').textContent = outro ? 'Observação (obrigatória em "Outro")' : 'Observação';
      $('#dc-o').placeholder = outro ? 'Descreva a situação do documento' : 'Ex.: aguardando assinatura do comprador';
      if (outro) $('#dc-o').focus();
    };
    $('#dc-s').onchange = sync; sync();
    $('#dc-ok').onclick = async () => {
      if ($('#dc-s').value === 'outro' && !$('#dc-o').value.trim()) { $('#dc-err').textContent = 'Em "Outro", escreva a observação.'; $('#dc-err').hidden = false; $('#dc-o').focus(); return; }
      try { await api('PUT', `/api/vehicles/${item.id}/doc`, { status: $('#dc-s').value, obs: $('#dc-o').value, entrega: $('#dc-e').value }); closeModal(); toast('Documento atualizado'); refresh(); }
      catch (e) { $('#dc-err').textContent = e.message; $('#dc-err').hidden = false; }
    };
  }
  function docSteps(i) {
    const keys = Object.keys(S.me.options.doc_status || {}).filter((k) => k !== 'outro');
    if (i.status === 'outro') return `<span class="pill p-muted" title="${esc(i.obs || '')}">Outro</span>${i.obs ? `<br><span class="sub">${esc(i.obs)}</span>` : ''}`;
    const at = keys.indexOf(i.status);
    return `<div class="dsteps" title="${esc(i.status_label)}">${keys.map((k, n) => `<i class="${n <= at ? 'on' : ''}"></i>`).join('')}</div><span class="sub">${esc(i.status_label)}</span>`;
  }

  /* ======================= Preparação e custos do carro (v2.14/v2.15) e carros em avaliação ======================= */
  // Uma lista só por carro: o que falta fazer (preparação) e o que já foi feito, cada item com seu valor.
  // O valor de um item a fazer é custo previsto; quando o item fica feito, vira custo realizado (lucro previsto e resultados).
  const PREP_CATS = () => S.me.options.custos || {};
  const prepAbertos = (v) => (v?.preparacao?.itens || []).filter((i) => !i.feito);
  // Selo no card do carro: "🔧 3 a preparar" (abre a lista).
  function prepPill(v) {
    const p = v?.preparacao; if (!p || !p.abertos) return '';
    const lista = prepAbertos(v).map((i) => i.descricao).join(' · ');
    return `<button class="pill ${p.atrasados ? 'p-bad' : 'p-warn'} badge-btn" type="button" data-prepv="${v.id}" title="${esc(lista)}">🔧 ${p.abertos} a preparar</button>`;
  }
  const prepItemHtml = (i, fin) => `<div class="prepi ${i.feito ? 'ok' : ''} ${i.atrasado ? 'late' : ''}" data-prepid="${i.id}">
      <button class="prepck" type="button" data-prepok="${i.id}" data-feito="${i.feito ? 1 : 0}" title="${i.feito ? 'Voltar para a fazer' : 'Marcar como feito'}" aria-label="${i.feito ? 'Voltar para a fazer' : 'Marcar como feito'}">${i.feito ? '✓' : ''}</button>
      <div class="prept"><b>${esc(i.descricao)}</b><span class="sub">${esc(i.categoria_label)}${i.parceiro_nome ? ` · ${esc(i.parceiro_nome)}` : ''}${i.status === 'andamento' ? ' · <span class="pill p-info">em andamento</span>' : ''}${!i.feito && i.prazo ? ` · ${i.atrasado ? '<span class="neg">' : ''}até ${fmtDate(i.prazo)}${i.atrasado ? '</span>' : ''}` : ''}${i.feito && i.feito_em ? ` · feito em ${fmtDate(i.feito_em)}` : ''}</span></div>
      <div class="prepa">${fin && i.custo ? `<span class="prepv ${i.feito ? '' : 'prev'}" title="${i.feito ? 'Custo realizado' : 'Custo previsto'}">${brl(i.custo)}</span>` : ''}${!i.feito ? `<button class="linkbtn" type="button" data-prepand="${i.id}" data-st="${i.status === 'andamento' ? 'pendente' : 'andamento'}">${i.status === 'andamento' ? 'parar' : 'iniciar'}</button>` : ''}<button class="linkbtn" type="button" data-prepedit="${i.id}" title="Editar">editar</button><button class="linkbtn danger" type="button" data-prepdel="${i.id}" title="Excluir">✕</button></div></div>`;
  const parceiroSel = (id, val) => (PARTNERS?.partners?.length ? `<select id="${id}" aria-label="Parceiro"><option value="">Parceiro (opcional)</option>${PARTNERS.partners.map((p) => `<option value="${p.id}" ${String(p.id) === String(val || '') ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select>` : '');
  const prepAddHtml = (fin) => `<div class="prepadd">
      <textarea id="pp-txt" rows="3" placeholder="O que precisa fazer ou o que já foi feito? Um item por linha. Ex.: repintar para-choque traseiro&#10;trocar lâmpada do farol esquerdo&#10;costurar rasgo do banco do motorista"></textarea>
      <div class="prepaddf"><select id="pp-st" aria-label="Situação"><option value="pendente">A fazer</option><option value="feito">Já feito</option></select>
      <select id="pp-cat" aria-label="Categoria"><option value="">Categoria automática</option>${opt(Object.entries(PREP_CATS()), '')}</select>
      ${fin ? '<input id="pp-custo" inputmode="numeric" placeholder="Valor (R$)" aria-label="Valor">' : ''}<input id="pp-prazo" type="date" aria-label="Prazo ou data" title="Prazo (a fazer) ou data (já feito)">${parceiroSel('pp-p')}
      <button class="btn primary sm" type="button" id="pp-add">Adicionar</button></div></div>`;
  const prepLer = () => {
    const st = $('#pp-st')?.value || 'pendente'; const dt = $('#pp-prazo')?.value || '';
    return { itens: ($('#pp-txt')?.value || '').split('\n').map((s) => s.trim()).filter(Boolean).map((descricao) => ({ descricao, status: st, categoria: $('#pp-cat')?.value || '', custo: $('#pp-custo')?.value || '', prazo: st === 'feito' ? '' : dt, data: st === 'feito' ? dt : '', parceiro_id: $('#pp-p')?.value || '' })) };
  };
  const prepResumo = (p, fin) => {
    if (!p?.total) return '';
    return `<div class="prepsum"><span><b>${p.abertos}</b> a fazer${fin && p.custo_aberto ? ` · previsto <b>${brl(p.custo_aberto)}</b>` : ''}</span><span><b>${p.feitos}</b> feito(s)${fin && p.custo_feito ? ` · gasto <b>${brl(p.custo_feito)}</b>` : ''}</span></div>`;
  };

  async function prepRefresh() {
    await X.loadVehicles();
    if (S.view === 'novo') { const d = S.draft; const v = d?.id && S.vehicles.find((x) => x.id === d.id); if (v) { d.preparacao = v.preparacao; prepFormPanel(true); gestaoSync(); } }
    else if (!$('#scrim') || $('#prepModal')) X.render();
  }
  // Ações nos itens (valem em qualquer tela: modal, formulário, gestão e painel).
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-prepv],[data-prepok],[data-prepand],[data-prepdel],[data-prepest],[data-prepedit]'); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const vid = () => Number(b.closest('[data-prepvid]')?.dataset.prepvid || 0);
    const reabrir = async () => { await prepRefresh(); if ($('#prepModal') && vid()) prepModal(vid()); else if ($('#finModal') && vid()) financeModal(vid()); };
    try {
      if (b.dataset.prepv) return prepModal(Number(b.dataset.prepv));
      if (b.dataset.prepest) {
        const v = await api('POST', `/api/vehicles/${b.dataset.prepest}/estoque`);
        toast(`${v.marca} ${v.modelo} entrou no estoque${v.status === 'rascunho' ? ' (complete o cadastro para publicar)' : ''}`, 5000);
        await X.loadVehicles(); if (S.view === 'novo') X.go('estoque'); else X.render();
        return;
      }
      if (b.dataset.prepedit) return prepEdit(b.closest('.prepi'), Number(b.dataset.prepedit), reabrir);
      if (b.dataset.prepdel) {
        const row = b.closest('.prepi');
        return confirmBox('Excluir este item?', `"${esc(row?.querySelector('b')?.textContent || '')}" sai da lista do carro${can('financeiro') ? ' e o valor dele sai dos custos' : ''}.`, 'Excluir', async () => {
          await api('DELETE', `/api/preparacao/${b.dataset.prepdel}`); toast('Item excluído'); await reabrir();
        }, true);
      }
      b.disabled = true;
      if (b.dataset.prepok) await api('PUT', `/api/preparacao/${b.dataset.prepok}`, { status: b.dataset.feito === '1' ? 'pendente' : 'feito' });
      if (b.dataset.prepand) await api('PUT', `/api/preparacao/${b.dataset.prepand}`, { status: b.dataset.st });
      await reabrir();
    } catch (err) { toast(err.message); b.disabled = false; }
  }, true);

  // Edição do item na própria linha.
  function prepEdit(row, id, done) {
    const v = S.vehicles.find((x) => (x.preparacao?.itens || []).some((i) => i.id === id));
    const i = v?.preparacao.itens.find((x) => x.id === id); if (!row || !i) return;
    const fin = can('financeiro');
    row.outerHTML = `<div class="prepedit" id="pe-row"><input id="pe-d" value="${esc(i.descricao)}" aria-label="Descrição">
      <div class="prepaddf"><select id="pe-st" aria-label="Situação">${Object.entries({ pendente: 'A fazer', andamento: 'Em andamento', feito: 'Feito' }).map(([k, l]) => `<option value="${k}" ${k === i.status ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select id="pe-c" aria-label="Categoria">${opt(Object.entries(PREP_CATS()), i.categoria)}</select>
      ${fin ? `<input id="pe-v" inputmode="numeric" placeholder="Valor (R$)" value="${i.custo || ''}" aria-label="Valor">` : ''}<input id="pe-dt" type="date" value="${esc((i.feito ? i.feito_em : i.prazo) || '')}" title="Prazo (a fazer) ou data (feito)" aria-label="Data">${parceiroSel('pe-p', i.parceiro_id)}
      <button class="btn sm" type="button" id="pe-x">Cancelar</button><button class="btn sm primary" type="button" id="pe-ok">Salvar</button></div></div>`;
    $('#pe-d').focus();
    $('#pe-x').onclick = () => done();
    $('#pe-ok').onclick = async () => {
      const st = $('#pe-st').value; const dt = $('#pe-dt').value;
      const body = { descricao: $('#pe-d').value, status: st, categoria: $('#pe-c').value, prazo: st === 'feito' ? i.prazo : dt, data: st === 'feito' ? dt : undefined };
      if ($('#pe-v')) body.custo = $('#pe-v').value;
      if ($('#pe-p')) body.parceiro_id = $('#pe-p').value;
      try { await api('PUT', `/api/preparacao/${id}`, body); toast('Item atualizado'); await done(); } catch (err) { toast(err.message); }
    };
  }
  function prepAddBind(vehicleId, onLocal) {
    $('#pp-add').onclick = async () => {
      const b = prepLer(); if (!b.itens.length) { $('#pp-txt').focus(); return; }
      if (!vehicleId) return onLocal(b.itens);
      try {
        await api('POST', `/api/vehicles/${vehicleId}/preparacao`, b);
        toast(b.itens.length === 1 ? 'Item adicionado' : `${b.itens.length} itens adicionados`);
        await prepRefresh(); if ($('#prepModal')) prepModal(vehicleId); else if ($('#finModal')) financeModal(vehicleId);
      } catch (err) { toast(err.message, 6000); }
    };
    if ($('#pp-st')) $('#pp-st').onchange = () => { $('#pp-prazo').title = $('#pp-st').value === 'feito' ? 'Data em que foi feito' : 'Prazo (opcional)'; };
  }

  async function prepModal(vid) {
    await Promise.all([X.loadVehicles(), loadPartners().catch(() => null)]);
    const v = S.vehicles.find((x) => x.id === vid); if (!v) return;
    const fin = can('financeiro');
    const it = v.preparacao?.itens || [];
    modal(`<div id="prepModal" data-prepvid="${v.id}"><h3>Preparação e custos · ${esc(v.marca)} ${esc(v.modelo)} <span class="sub">${esc(v.placa || '')}</span></h3>
      ${prepResumo(v.preparacao, fin) || '<p class="sub" style="margin:0 0 8px">Nada anotado ainda.</p>'}
      <div class="preplist">${it.map((i) => prepItemHtml(i, fin)).join('')}</div>
      ${prepAddHtml(fin)}
      <div class="modal-foot">${v.status === 'avaliacao' && can('cadastrar') ? `<button class="btn" type="button" data-prepest="${v.id}">Passar para o estoque</button>` : ''}<button class="btn" data-close type="button">Fechar</button></div></div>`, true);
    prepAddBind(v.id);
    setTimeout(() => $('#pp-txt')?.focus(), 30);
  }

  // Formulário do carro: entrada (estoque ou avaliação) e a lista única de preparação e custos.
  function prepFormPanel(atualizar) {
    const d = S.draft; if (!d) return;
    const fin = can('financeiro');
    if (!d.id && X._novoAval) { d.avaliacao = true; X._novoAval = false; }
    const aval = d.id ? d.status === 'avaliacao' : !!d.avaliacao;
    const novos = d._prepNovos || (d._prepNovos = []);
    const itens = d.id ? (d.preparacao?.itens || []) : [];
    const html = `<div class="panel" id="prepPanel" data-prepvid="${d.id || ''}"><h2>Entrada, preparação e custos</h2>
      ${!d.id ? `<div class="entradas" role="radiogroup" aria-label="Este carro entra como">
          <label class="ent"><input type="radio" name="v-entrada" value="estoque" ${aval ? '' : 'checked'}><span><b>Estoque</b><em>Já é da loja: entra no estoque e pode ser publicado.</em></span></label>
          <label class="ent"><input type="radio" name="v-entrada" value="avaliacao" ${aval ? 'checked' : ''}><span><b>Em avaliação</b><em>Ainda avaliando a compra/troca. Fica na lista marcado, fora da vitrine e das publicações.</em></span></label></div>`
        : aval ? `<div class="warnbox conn-row"><span><b>Carro em avaliação.</b> Não aparece na vitrine nem pode ser publicado.</span>${can('cadastrar') ? `<button class="btn primary sm" type="button" data-prepest="${d.id}">Passar para o estoque</button>` : ''}</div>` : ''}
      <p class="lead" style="margin-top:10px">Tudo o que o carro precisa ou já recebeu: o que falta arrumar antes de vender e as manutenções e gastos já feitos.${fin ? ' O valor de cada item entra no lucro previsto: a fazer = previsto, feito = realizado.' : ''} Marque ✓ quando ficar pronto.</p>
      ${d.id ? prepResumo(d.preparacao, fin) : ''}
      <div class="preplist">${itens.map((i) => prepItemHtml(i, fin)).join('')}${novos.map((n, k) => `<div class="prepi ${n.status === 'feito' ? 'ok' : ''}"><span class="prepck" aria-hidden="true">${n.status === 'feito' ? '✓' : ''}</span><div class="prept"><b>${esc(n.descricao)}</b><span class="sub">${n.categoria ? esc(PREP_CATS()[n.categoria] || n.categoria) : 'categoria automática'} · <span class="pill p-muted">a salvar</span>${n.prazo ? ` · até ${fmtDate(n.prazo)}` : ''}</span></div><div class="prepa">${fin && num(n.custo) ? `<span class="prepv ${n.status === 'feito' ? '' : 'prev'}">${brl(num(n.custo))}</span>` : ''}<button class="linkbtn danger" type="button" data-prepnovo="${k}">✕</button></div></div>`).join('')}</div>
      ${prepAddHtml(fin)}</div>`;
    const atual = $('#prepPanel');
    if (atual) { if (!atualizar) return; atual.outerHTML = html; }
    // v2.19: custos e preparação depois dos dados do carro (e do proprietário), não antes
    else { const alvo = $('#ownerPanel') || $('#vfDados'); if (!alvo) return; alvo.insertAdjacentHTML('afterend', html); }
    $$('input[name="v-entrada"]').forEach((r) => { r.onchange = () => { d.avaliacao = r.value === 'avaliacao' && r.checked; const sp = $('#salvarPub'); if (sp) sp.hidden = d.avaliacao; }; });
    if ($('#salvarPub')) $('#salvarPub').hidden = aval;
    $$('[data-prepnovo]').forEach((b) => { b.onclick = () => { novos.splice(Number(b.dataset.prepnovo), 1); prepFormPanel(true); gestaoSync(); }; });
    prepAddBind(d.id, (itensNovos) => { d._prepNovos = [...novos, ...itensNovos]; prepFormPanel(true); gestaoSync(); });
    if (!PARTNERS) loadPartners().then(() => { if ($('#prepPanel') && !$('#pp-p') && PARTNERS?.partners?.length) prepFormPanel(true); }).catch(() => {});
  }
  // Soma dos itens (salvos e ainda não salvos) para a previsão de lucro do formulário.
  function prepTotais(d) {
    const salvos = d?.id ? (d.preparacao?.itens || []) : [];
    const novos = d?._prepNovos || [];
    const all_ = [...salvos.map((i) => ({ feito: i.feito, v: i.custo || 0 })), ...novos.map((n) => ({ feito: n.status === 'feito', v: num(n.custo) }))];
    return { feitos: all_.filter((x) => x.feito).reduce((s, x) => s + x.v, 0), prev: all_.filter((x) => !x.feito).reduce((s, x) => s + x.v, 0) };
  }
  const afterSaveAntes = X.afterSave;
  X.afterSave = async (v, d) => {
    await afterSaveAntes?.(v, d);
    if (d._prepNovos?.length) { await api('POST', `/api/vehicles/${v.id}/preparacao`, { itens: d._prepNovos }); d._prepNovos = []; }
  };

  /* ======================= Pendências dos carros (v2.13) ======================= */
  const PD = { filtro: 'abertas', tipo: '', veiculo: 0, data: null };
  async function pendBadges() {
    const R = await api('GET', '/api/pendencias/resumo').catch(() => ({}));
    $$('.list .row').forEach((row) => {
      const id = Number(row.querySelector('[data-id]')?.dataset.id); const r = R[id];
      const st = row.querySelector('.state'); if (!r || !st || st.querySelector('[data-pendgo]')) return;
      st.insertAdjacentHTML('beforeend', `<button class="pill ${r.vencidas ? 'p-bad' : 'p-warn'} badge-btn" type="button" data-pendgo="${id}" title="Ver em Gestão > Pendências">⚠ ${r.n} ${r.n === 1 ? 'pendência' : 'pendências'}${r.total ? ` · ${brl(r.total)}` : ''}</button>`);
    });
    $$('[data-pendgo]').forEach((b) => { b.onclick = () => { PD.veiculo = Number(b.dataset.pendgo); PD.filtro = 'abertas'; gTab = 'pend'; X.go('gestao'); }; });
  }
  const pendRows = (L) => L.map((p) => `<tr class="${p.aberta ? '' : 'muted'}">
      <td>${p.veiculo ? `<button class="vlink" type="button" data-vp="${p.veiculo.id}">${esc(p.veiculo.titulo)}</button><br><span class="sub">${esc(p.veiculo.placa)}${p.veiculo.vendido ? ` · <span class="pill p-muted">vendido</span>${p.veiculo.comprador ? ' ' + esc(p.veiculo.comprador.split(' ')[0]) : ''}` : ''}</span>` : '<span class="sub">—</span>'}</td>
      <td><b>${esc(p.tipo_label)}</b>${p.descricao ? `<br><span class="sub">${esc(p.descricao)}</span>` : ''}</td>
      <td class="r">${p.valor ? brl(p.valor) : '<span class="sub">—</span>'}</td>
      <td>${p.vencimento ? `${fmtDate(p.vencimento)}<br><span class="sub ${p.vencida ? 'neg' : p.aberta && p.vence_em <= 7 ? 'warn' : ''}">${!p.aberta ? '' : p.vencida ? `vencida há ${-p.vence_em} dia(s)` : p.vence_em === 0 ? 'vence hoje' : `em ${p.vence_em} dia(s)`}</span>` : '<span class="sub">—</span>'}</td>
      <td>${esc(p.responsavel_label)}</td>
      <td><span class="pill ${p.status === 'resolvida' ? 'p-ok' : p.status === 'cancelada' ? 'p-muted' : p.vencida ? 'p-bad' : p.status === 'andamento' ? 'p-info' : 'p-warn'}">${esc(p.status_label)}</span>${p.obs ? `<br><span class="sub">${esc(p.obs.slice(0, 80))}</span>` : ''}</td>
      <td><div class="btnrow" style="gap:4px;flex-wrap:nowrap">${p.aberta ? `<button class="btn sm" type="button" data-pok="${p.id}">Resolvida</button>` : ''}<button class="btn sm ${p.aberta ? 'primary' : ''}" type="button" data-ped="${p.id}">${p.aberta ? 'Atualizar' : 'Abrir'}</button></div></td></tr>`).join('');
  async function pendHtml() {
    const D = await api('GET', '/api/pendencias'); PD.data = D;
    const ab = D.itens.filter((p) => p.aberta);
    const venc = ab.filter((p) => p.vencida);
    const semana = ab.filter((p) => !p.vencida && p.vence_em !== null && p.vence_em <= 7);
    const total = ab.reduce((t, p) => t + (p.valor || 0), 0);
    const res30 = D.itens.filter((p) => p.status === 'resolvida' && p.resolvido_em && diasDesde(p.resolvido_em) <= 30).length;
    let L = D.itens;
    if (PD.filtro === 'abertas') L = ab; else if (PD.filtro === 'vencidas') L = venc; else if (PD.filtro === 'fechadas') L = D.itens.filter((p) => !p.aberta);
    if (PD.tipo) L = L.filter((p) => p.tipo === PD.tipo);
    if (PD.veiculo) L = L.filter((p) => p.veiculo?.id === PD.veiculo);
    const vsel = PD.veiculo && S.vehicles.find((v) => v.id === PD.veiculo);
    return `<div class="kpis">
        <div class="kpi"><span>Em aberto</span><b>${ab.length}</b><em>${new Set(ab.map((p) => p.vehicle_id)).size} carro(s)</em></div>
        <div class="kpi"><span>Vencidas</span><b class="${venc.length ? 'neg' : ''}">${venc.length}</b><em>passaram do vencimento</em></div>
        <div class="kpi"><span>Vencem em 7 dias</span><b class="${semana.length ? 'warn' : ''}">${semana.length}</b><em>resolver logo</em></div>
        <div class="kpi"><span>Valor em aberto</span><b>${brl(total)}</b><em>multas, IPVA, taxas…</em></div>
        <div class="kpi"><span>Resolvidas (30 dias)</span><b>${res30}</b></div>
      </div>
      <div class="toolbar" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
        <div class="chips">${[['abertas', `Em aberto (${ab.length})`], ['vencidas', `Vencidas (${venc.length})`], ['fechadas', 'Resolvidas e canceladas'], ['todas', 'Todas']].map(([k, l]) => `<button class="chip" type="button" data-pf="${k}" aria-pressed="${k === PD.filtro}">${l}</button>`).join('')}</div>
        <select id="pd-tipo" aria-label="Tipo de pendência" style="width:auto"><option value="">Todos os tipos</option>${opt(Object.entries(D.tipos), PD.tipo)}</select>
        ${vsel ? `<span class="pill p-info">${esc(vsel.marca)} ${esc(vsel.modelo)} ${esc(vsel.placa || '')} <button class="vlink" type="button" id="pd-vx" aria-label="Ver todos os carros">✕</button></span>` : ''}
        <span class="grow1"></span><button class="btn primary" type="button" id="pd-new">+ Nova pendência</button>
      </div>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th>Pendência</th><th class="r">Valor</th><th>Vencimento</th><th>Responsável</th><th>Situação</th><th></th></tr></thead><tbody>
        ${pendRows(L) || `<tr><td colspan="7" class="sub">${D.itens.length ? 'Nenhuma pendência com esse filtro.' : 'Nenhuma pendência registrada. Use <b>+ Nova pendência</b> para multas, IPVA, licenciamento, restrição judicial, gravame, recall ou outro débito de um carro em estoque ou já vendido.'}</td></tr>`}</tbody></table></div>
      <p class="note">Antes de comprar e antes de vender, consulte a placa no Detran do estado e no Renajud. Registre aqui o que precisar ser resolvido e quem é o responsável: loja, antigo dono ou comprador.</p>`;
  }
  function pendBind() {
    $$('[data-pf]').forEach((b) => { b.onclick = () => { PD.filtro = b.dataset.pf; X.render(); }; });
    if ($('#pd-tipo')) $('#pd-tipo').onchange = () => { PD.tipo = $('#pd-tipo').value; X.render(); };
    if ($('#pd-vx')) $('#pd-vx').onclick = () => { PD.veiculo = 0; X.render(); };
    if ($('#pd-new')) $('#pd-new').onclick = () => pendModal(null, PD.veiculo || 0, () => X.render());
    $$('[data-ped]').forEach((b) => { b.onclick = () => pendModal(PD.data.itens.find((p) => p.id === Number(b.dataset.ped)), 0, () => X.render()); });
    $$('[data-pok]').forEach((b) => { b.onclick = async () => { try { await api('PUT', `/api/pendencias/${b.dataset.pok}`, { status: 'resolvida', obs: 'Marcada como resolvida' }); toast('Pendência resolvida'); X.render(); } catch (e) { toast(e.message, 6000); } }; });
  }
  async function pendModal(p, vehicleId, done) {
    const M = PD.data || await api('GET', '/api/pendencias').catch(() => null);
    if (!M) return toast('Não consegui carregar as pendências.');
    PD.data = M;
    const hist = p ? await api('GET', `/api/pendencias/${p.id}/historico`).catch(() => []) : [];
    const vid = p?.vehicle_id || vehicleId || 0;
    const vs = [...S.vehicles].sort((a, b) => (a.status === 'vendido') - (b.status === 'vendido') || `${a.marca} ${a.modelo}`.localeCompare(`${b.marca} ${b.modelo}`));
    const vopt = (v) => `<option value="${v.id}" ${v.id === vid ? 'selected' : ''}>${esc(`${v.marca} ${v.modelo} ${v.ano_modelo || ''}${v.placa ? ' · ' + v.placa : ''}`)}</option>`;
    modal(`<h3>${p ? 'Pendência: ' + esc(p.tipo_label) : 'Nova pendência'}</h3>
      <div class="fields">
        <div class="f w6"><label for="pd-v">Veículo</label><select id="pd-v"><option value="">Escolha o carro</option><optgroup label="Em estoque">${vs.filter((v) => v.status !== 'vendido').map(vopt).join('')}</optgroup><optgroup label="Vendidos">${vs.filter((v) => v.status === 'vendido').map(vopt).join('')}</optgroup></select></div>
        <div class="f w3"><label for="pd-t">Tipo</label><select id="pd-t">${opt(Object.entries(M.tipos), p?.tipo || 'multa')}</select></div>
        <div class="f w3"><label for="pd-d">Descrição</label><input id="pd-d" maxlength="300" value="${esc(p?.descricao || '')}" placeholder="Ex.: multa de velocidade (AIT 123), IPVA 2025"></div>
        <div class="f"><label for="pd-val">Valor (R$)</label><input id="pd-val" inputmode="decimal" value="${p?.valor ? String(p.valor).replace('.', ',') : ''}" placeholder="0,00"></div>
        <div class="f"><label for="pd-ven">Vencimento / prazo</label><input id="pd-ven" type="date" value="${esc(p?.vencimento || '')}"></div>
        <div class="f w2"><label for="pd-r">Quem resolve / paga</label><select id="pd-r">${opt(Object.entries(M.responsaveis), p?.responsavel || 'loja')}</select></div>
        <div class="f w2"><label for="pd-s">Situação</label><select id="pd-s">${opt(Object.entries(M.status), p?.status || 'aberta')}</select></div>
        <div class="f w6"><label for="pd-o">${p ? 'Andamento (fica no histórico)' : 'Observação'}</label><input id="pd-o" maxlength="1000" placeholder="Ex.: boleto pedido ao despachante; antigo dono vai pagar até sexta"></div>
      </div>
      ${p ? `<h4>Histórico</h4><div class="timeline">${hist.map((h) => `<div><b>${esc(h.status_label)}</b> <span class="sub">${fmtDate(h.created_at)}${h.user_name ? ' · ' + esc(h.user_name) : ''}</span>${h.obs ? `<br>${esc(h.obs)}` : ''}</div>`).join('') || '<p class="sub">Sem registros.</p>'}</div>` : ''}
      <div class="err" id="pd-err" hidden></div>
      <div class="modal-foot">${p && can('gestao') ? '<button class="btn ghost danger" type="button" id="pd-del" style="margin-right:auto">Excluir</button>' : ''}<button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="pd-ok" type="button">${p ? 'Salvar' : 'Registrar'}</button></div>`, true);
    $('#pd-ok').onclick = async () => {
      const body = { vehicle_id: $('#pd-v').value, tipo: $('#pd-t').value, descricao: $('#pd-d').value, valor: $('#pd-val').value, vencimento: $('#pd-ven').value, responsavel: $('#pd-r').value, status: $('#pd-s').value, obs: $('#pd-o').value };
      if (!body.vehicle_id) { $('#pd-err').textContent = 'Escolha o veículo.'; $('#pd-err').hidden = false; return; }
      try { await api(p ? 'PUT' : 'POST', p ? `/api/pendencias/${p.id}` : '/api/pendencias', body); closeModal(); toast(p ? 'Pendência atualizada' : 'Pendência registrada'); done?.(); }
      catch (e) { $('#pd-err').textContent = e.message; $('#pd-err').hidden = false; }
    };
    if ($('#pd-del')) $('#pd-del').onclick = () => confirmBox('Excluir a pendência?', 'Use só para registro feito por engano. Se ela foi paga ou resolvida, marque a situação como Resolvida para manter o histórico.', 'Excluir', async () => { await api('DELETE', `/api/pendencias/${p.id}`); toast('Pendência excluída'); done?.(); }, true);
  }

  /* ======================= Gráficos simples ======================= */
  function hbars(list, val, fmt = (x) => x, label = (x) => x.label) {
    const max = Math.max(1, ...list.map((x) => Math.abs(val(x))));
    return `<div class="hbars">${list.map((x) => `<div class="hb"><span class="hl">${esc(label(x))}</span><span class="ht"><i style="width:${Math.max(2, Math.round((Math.abs(val(x)) / max) * 100))}%" class="${val(x) < 0 ? 'neg-bg' : ''}"></i></span><b>${fmt(val(x))}</b></div>`).join('')}</div>`;
  }
  function bars(meses, fin) {
    const max = Math.max(1, ...meses.map((m) => m.vendidos));
    const w = 600 / meses.length;
    const nome = (k) => new Date(k + '-15').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    const mil = (x) => (Math.abs(x) >= 1000 ? `${Math.round(x / 1000)} mil` : x ? String(x) : '');
    return `<svg viewBox="0 0 600 ${fin ? 200 : 180}" class="chart" role="img" aria-label="Carros vendidos por mês">${meses.map((m, i) => {
      const h = Math.round((m.vendidos / max) * 120); const x = i * w + w * 0.18; const bw = w * 0.64;
      return `<g><rect x="${x}" y="${150 - h}" width="${bw}" height="${h}" rx="4" class="bar"></rect><text x="${x + bw / 2}" y="${144 - h}" text-anchor="middle" class="bv">${m.vendidos || ''}</text><text x="${x + bw / 2}" y="168" text-anchor="middle" class="bl">${nome(m.mes)}</text>${fin ? `<text x="${x + bw / 2}" y="186" text-anchor="middle" class="bs ${m.lucro < 0 ? 'neg' : ''}">${mil(m.lucro)}</text>` : ''}</g>`;
    }).join('')}</svg>`;
  }

  /* ======================= Tela: Gestão ======================= */
  let gTab = '';
  let docFiltro = 'andamento';
  let despMes = today().slice(0, 7);
  // v2.24.1: Resultados (vendas, DRE, comparativos) virou aba da Gestão; a tela continua em #resultados, com as
  // mesmas abas no topo, e saiu do menu lateral.
  const gestaoTabs = () => {
    const fin = can('financeiro');
    return [fin && ['estoque', 'Estoque e margem'], ['local', 'Acompanhamento'], can('gestao') && ['res', 'Resultados'], (can('vender') || can('gestao')) && ['docs', 'Documentação'], (can('vender') || can('gestao')) && ['pend', 'Pendências'], (can('vender') || can('gestao')) && ['contatos', 'Contatos'], fin && ['desp', 'Despesas da loja'], ['parc', 'Parceiros']].filter(Boolean);
  };
  const gestaoTabsHtml = (ativa) => `<div class="chips tabs" style="margin-bottom:14px">${gestaoTabs().map(([k, l]) => `<button class="chip" type="button" data-gt="${k}" aria-pressed="${k === ativa}">${l}</button>`).join('')}</div>`;
  const ligarGestaoTabs = () => $$('[data-gt]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.gt === 'res') return S.view === 'resultados' ? X.render() : X.go('resultados');
      gTab = b.dataset.gt;
      return S.view === 'gestao' ? X.render() : X.go('gestao');
    };
  });
  X.views.gestao = {
    async html() {
      const fin = can('financeiro');
      const tabs = gestaoTabs().filter((t) => t[0] !== 'res');
      if (!tabs.some((t) => t[0] === gTab)) gTab = tabs[0][0];
      const P = await loadPartners(true);
      const V = S.vehicles.filter((v) => v.status !== 'vendido');
      const label = (key, list) => ((list || []).find((p) => p.key === key)?.label || '').split(' (')[0];
      let body = '';
      if (gTab === 'estoque') {
        const linhas = V.filter((v) => v.status !== 'avaliacao').map((v) => ({ v, f: v.financeiro || {} })).sort((a, b) => b.v.dias_estoque - a.v.dias_estoque);
        const tot = linhas.reduce((a, { f }) => ({ inv: a.inv + (f.investido || 0), prev: a.prev + (f.custos_previstos || 0), lp: a.lp + (f.previsto?.liquido || 0), sb: a.sb + (f.falta_base ? 1 : 0) }), { inv: 0, prev: 0, lp: 0, sb: 0 });
        const venda = V.reduce((s, v) => s + (v.preco_anuncio || 0), 0);
        body = `<div class="kpis">
            <div class="kpi"><span>Carros no estoque</span><b>${V.filter((v) => v.status !== 'avaliacao').length}</b><em>${V.filter((v) => v.parado).length} parado(s) · idade média ${V.length ? Math.round(V.reduce((s, v) => s + v.dias_estoque, 0) / V.length) : 0} dias</em></div>
            <div class="kpi"><span>Capital investido</span><b>${brl(tot.inv)}</b><em>compra + manutenções feitas</em></div>
            <div class="kpi"><span>Custos previstos</span><b>${brl(tot.prev)}</b><em>ainda a gastar</em></div>
            <div class="kpi"><span>Valor em anúncios</span><b>${brl(venda)}</b><em>preço (ou oferta) somado</em></div>
            <div class="kpi"><span>Lucro previsto</span><b class="${tot.lp < 0 ? 'neg' : ''}">${brl(tot.lp)}</b><em>${tot.sb ? `${tot.sb} carro(s) sem valor de compra` : 'pelos preços anunciados'}</em></div>
          </div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th>Propriedade</th><th>Origem</th><th class="r">Dias</th><th class="r">Compra / repasse</th><th class="r">Feitos</th><th class="r">Previstos</th><th class="r">Anúncio</th><th class="r">Lucro previsto</th><th></th></tr></thead><tbody>
          ${linhas.map(({ v, f }) => `<tr><td><div class="vcell"><div><button class="vlink" type="button" data-vp="${v.id}">${esc(v.marca)} ${esc(v.modelo)}</button><br><span class="sub">${esc(v.versao || '')} ${esc(v.placa || '')}</span></div>${v.photos?.[0] ? `<img class="vthumb" src="${esc(v.photos[0].mini || v.photos[0].url)}" alt="" loading="lazy" data-vp="${v.id}">` : '<span class="vthumb none"></span>'}</div></td><td>${esc(label(v.proprietario_tipo, S.me.options.propriedade))}${TERC.includes(v.proprietario_tipo) && v.proprietario_nome ? `<br>${v.proprietario_tel ? `<a class="link sub" href="${esc(waLink(v.proprietario_tel, `Olá ${v.proprietario_nome.split(' ')[0]}, aqui é da ${S.me.store.name}. Sobre o seu ${v.marca} ${v.modelo}:`))}" target="_blank" rel="noopener">💬 ${esc(v.proprietario_nome)}</a>` : `<span class="sub">${esc(v.proprietario_nome)}</span>`}` : v.doc_tipo && v.doc_tipo !== 'loja' ? `<br><span class="sub">doc: ${esc(label(v.doc_tipo, S.me.options.documentacao))}</span>` : ''}${v.troca_de_id ? '<br><span class="pill p-info">🔁 troca</span>' : ''}</td><td>${esc(label(v.compra_origem, S.me.options.origem)) || '<span class="sub">—</span>'}</td>
            <td class="r ${v.parado ? 'warn' : ''}">${v.dias_estoque}</td><td class="r">${f.previsto ? brl(f.previsto.base) : (v.compra_valor ? brl(v.compra_valor) : '<span class="pill p-warn">informar</span>')}</td><td class="r">${brl(f.custos_realizados ?? f.custos_total ?? 0)}</td><td class="r">${f.custos_previstos ? brl(f.custos_previstos) : '—'}</td><td class="r">${brl(v.preco_anuncio)}</td>
            <td class="r ${f.previsto?.liquido < 0 ? 'neg' : ''}">${f.previsto ? `${brl(f.previsto.liquido)}<br><span class="sub">${pct(f.previsto.margem_pct)}%</span>` : '—'}</td>
            <td><button class="btn sm" type="button" data-fin="${v.id}">Abrir</button></td></tr>`).join('') || '<tr><td colspan="10" class="sub">Nenhum carro no estoque.</td></tr>'}</tbody></table></div>
          <p class="note">Dica: no cadastro de cada carro, a seção <b>Gestão do veículo</b> já calcula o lucro previsto enquanto você preenche.</p>`;
      }
      if (gTab === 'local') {
        const prepCarros = V.filter((v) => v.preparacao?.abertos).sort((a, b) => b.preparacao.atrasados - a.preparacao.atrasados || b.preparacao.abertos - a.preparacao.abertos);
        const prepFin = can('financeiro');
        const prepBox = `<div class="panel prepbox"><div class="ldh"><h2 style="margin:0">Preparação <span class="sub">${prepCarros.reduce((s, v) => s + v.preparacao.abertos, 0)} item(ns) em ${prepCarros.length} carro(s)</span></h2>
            ${prepFin && prepCarros.some((v) => v.preparacao.custo_aberto) ? `<span class="sub">Custo previsto: <b>${brl(prepCarros.reduce((s, v) => s + v.preparacao.custo_aberto, 0))}</b></span>` : ''}</div>
          ${prepCarros.length ? `<div class="prepgrid">${prepCarros.map((v) => `<div class="prepcar" data-prepvid="${v.id}"><div class="ldh"><span><button class="vlink" type="button" data-vp="${v.id}">${esc(v.marca)} ${esc(v.modelo)}</button> <span class="sub">${esc(v.placa || '')}</span>${v.status === 'avaliacao' ? ' <span class="pill p-aval">em avaliação</span>' : ''}</span><button class="linkbtn" type="button" data-prepv="${v.id}">+ item</button></div>
              <div class="preplist">${prepAbertos(v).map((i) => prepItemHtml(i, prepFin)).join('')}</div></div>`).join('')}</div>`
            : '<p class="sub" style="margin:6px 0 0">Nenhuma pendência de preparação. Anote o que precisa arrumar em cada carro pelo selo 🔧 no Estoque, no cadastro do carro ou aqui no botão "+ item" do card.</p>'}</div>`;
        const grupos = Object.entries(P.locais).map(([k, l]) => [k, l, V.filter((v) => (v.local_status || 'patio') === k)]).filter(([k, , list]) => list.length || k === 'patio');
        body = `${prepBox}<div class="board">${grupos.map(([k, l, list]) => `<div class="col"><h3>${esc(l)} <span class="sub">${list.length}</span></h3>${list.map((v) => `
          <div class="card2">
            <div class="t"><button class="vlink" type="button" data-vp="${v.id}">${esc(v.marca)} ${esc(v.modelo)}</button> <span class="sub">${esc(v.placa || '')}</span>${v.status === 'avaliacao' ? ' <span class="pill p-aval">em avaliação</span>' : ''}</div>
            ${v.preparacao?.total ? `<div style="margin:3px 0">${prepPill(v)}</div>` : `<div style="margin:3px 0"><button class="linkbtn" type="button" data-prepv="${v.id}">+ preparação</button></div>`}
            ${v.local_parceiro ? `<div class="sub">${esc(v.local_parceiro.nome)} · ${esc(v.local_parceiro.tipo)}${v.local_obs ? ' · ' + esc(v.local_obs) : ''}</div>
              <div class="sub">Há ${v.local_dias} dia(s)${v.local_previsao ? ` · previsão ${fmtDate(v.local_previsao)}` : ''}${v.local_previsao && v.local_previsao < today() ? ' <span class="pill p-bad">atrasado</span>' : ''}</div>` : v.status === 'avaliacao' ? '' : `<div class="sub">${v.dias_estoque} dias no estoque${v.parado ? ' · <span class="pill p-warn">parado</span>' : ''}</div>`}
            <div class="btnrow" style="gap:6px;margin-top:6px">${v.followup_url ? `<a class="btn sm" href="${esc(v.followup_url)}" target="_blank" rel="noopener">Pedir andamento (WhatsApp)</a>` : ''}${can('parceiros') ? `<button class="btn sm ${k === 'patio' ? '' : 'ghost'}" type="button" data-loc="${v.id}">${k === 'patio' ? 'Enviar para…' : 'Mudar'}</button>` : ''}</div>
          </div>`).join('') || '<p class="sub">Nenhum carro.</p>'}</div>`).join('')}</div>
          <p class="note">"Pedir andamento" abre o WhatsApp do parceiro com a mensagem pronta (carro, placa e desde quando está lá). Envio 100% automático exige a API paga do WhatsApp Business.</p>`;
      }
      if (gTab === 'docs') {
        const D = await api('GET', '/api/docs');
        const and = D.docs.filter((x) => !x.done);
        const list = docFiltro === 'andamento' ? and : docFiltro === 'concluidos' ? D.docs.filter((x) => x.done) : D.docs;
        body = `<div class="kpis">
            <div class="kpi"><span>Em andamento</span><b>${and.length}</b><em>vendidos com documento a concluir</em></div>
            <div class="kpi"><span>Sem preenchimento</span><b class="${and.filter((x) => x.status === 'pendente').length ? 'warn' : ''}">${and.filter((x) => x.status === 'pendente').length}</b><em>ATPV-e / recibo pendente</em></div>
            <div class="kpi"><span>Mais de 30 dias</span><b class="${and.filter((x) => x.dias > 30).length ? 'neg' : ''}">${and.filter((x) => x.dias > 30).length}</b><em>prazo legal de transferência: 30 dias</em></div>
            <div class="kpi"><span>Entregues (90 dias)</span><b>${D.docs.filter((x) => x.status === 'entregue').length}</b></div>
          </div>
          <div class="chips" style="margin-bottom:10px">${[['andamento', 'Em andamento'], ['concluidos', 'Concluídos'], ['todos', 'Todos']].map(([k, l]) => `<button class="chip" type="button" data-df="${k}" aria-pressed="${k === docFiltro}">${l}</button>`).join('')}</div>
          <div class="table-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th>Venda</th><th>Comprador</th><th>Etapa</th><th>Atualizado</th><th></th></tr></thead><tbody>
          ${list.map((i) => `<tr><td><button class="vlink" type="button" data-vp="${i.id}">${esc(i.titulo)}</button><br><span class="sub">${esc(i.placa || '')}${i.doc_tipo && i.doc_tipo !== 'loja' ? ` · doc: ${esc(label(i.doc_tipo, S.me.options.documentacao))}` : ''}</span></td>
            <td>${fmtDate(i.vendido_em)}<br><span class="sub ${!i.done && i.dias > 30 ? 'neg' : ''}">${i.dias} dias${i.vendedor ? ' · ' + esc(i.vendedor) : ''}</span></td>
            <td>${esc(i.comprador || '—')}${i.comprador_tel ? `<br><span class="sub">${esc(i.comprador_tel)}</span>` : ''}</td>
            <td>${docSteps(i)}${i.obs ? `<br><span class="sub">${esc(i.obs)}</span>` : ''}</td>
            <td>${fmtDate(i.atualizado)}</td>
            <td><div class="btnrow" style="gap:4px;flex-wrap:nowrap">${i.wa_url ? `<a class="btn sm" href="${esc(i.wa_url)}" target="_blank" rel="noopener" title="Avisar o comprador">WhatsApp</a>` : ''}<button class="btn sm primary" type="button" data-doc="${i.id}">Atualizar</button></div></td></tr>`).join('') || '<tr><td colspan="6" class="sub">Nada por aqui. Ao marcar um carro como vendido, a transferência do documento aparece nesta lista.</td></tr>'}</tbody></table></div>
          <p class="note">Etapas: ${Object.values(S.me.options.doc_status || {}).join(' → ')}. Em "Outro", escreva a observação.</p>
          <div class="infobox conn-row" style="margin-top:10px"><span><b>Multas, IPVA, licenciamento, restrição judicial ou gravame?</b> Registre e acompanhe na aba <b>Pendências</b>, para carros em estoque ou já vendidos.</span><button class="btn sm" type="button" data-gt="pend">Abrir Pendências</button></div>`;
        X._docs = D.docs;
      }
      if (gTab === 'desp') {
        const [y, m] = despMes.split('-').map(Number);
        const from = `${despMes}-01`; const to = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
        const [E, sellersE] = await Promise.all([api('GET', `/api/expenses?from=${from}&to=${to}`), api('GET', '/api/team/sellers').catch(() => [])]);
        const vendidosRec = S.vehicles.filter((v) => v.status === 'vendido').slice(0, 60);
        const total = E.despesas.reduce((s, e) => s + e.valor, 0);
        const cats = {}; E.despesas.forEach((e) => { cats[e.categoria_label] = (cats[e.categoria_label] || 0) + e.valor; });
        body = `<div class="toolbar" style="gap:8px;flex-wrap:wrap;margin-bottom:10px"><button class="btn sm" type="button" data-dm="-1" aria-label="Mês anterior">‹</button><b style="min-width:150px;text-align:center">${new Date(despMes + '-15').toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</b><button class="btn sm" type="button" data-dm="1" aria-label="Próximo mês">›</button></div>
          <div class="grid2">
            <div class="panel"><h2>Lançar despesa</h2>
              <div class="fields">
                <div class="f"><label for="ex-d">Data / vencimento</label><input id="ex-d" type="date" value="${despMes === today().slice(0, 7) ? today() : from}"></div>
                <div class="f"><label for="ex-c">Categoria</label><select id="ex-c">${opt(Object.entries(E.categorias), 'aluguel')}</select></div>
                <div class="f w3"><label for="ex-t">Descrição</label><input id="ex-t" placeholder="Ex.: aluguel do pátio"></div>
                <div class="f"><label for="ex-v">Valor (R$)</label><input id="ex-v" inputmode="numeric"></div>
                <div class="f ex-com"><label for="ex-vd">Vendedor</label><select id="ex-vd"><option value="">Selecione</option>${sellersE.map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
                <div class="f w3 ex-com"><label for="ex-vc">Venda (opcional)</label><select id="ex-vc"><option value="">—</option>${vendidosRec.map((v) => `<option value="${v.id}">${esc(v.marca)} ${esc(v.modelo)} ${esc(v.placa || '')}${v.vendido_em ? ' · ' + fmtDate(v.vendido_em) : ''}</option>`).join('')}</select></div>
                <div class="f"><label for="ex-r">Repetir</label><select id="ex-r"><option value="1">Só este mês</option><option value="3">3 meses</option><option value="6">6 meses</option><option value="12">12 meses</option></select></div>
                <div class="f" style="align-self:end"><label class="check" style="padding:8px 10px"><input type="checkbox" id="ex-p" checked><div><b>Já está pago</b></div></label></div>
              </div>
              <p class="note">Desmarque "Já está pago" para lançar uma <b>conta a pagar</b>: a data vira o vencimento e ela aparece no Painel até ser paga. Ao repetir, os meses seguintes entram como contas a pagar.</p>
              <div class="err" id="ex-err" hidden></div>
              <div class="form-foot"><button class="btn primary" type="button" id="ex-add">Lançar</button></div>
              <p class="note">Despesas fixas da loja (aluguel, salários, energia, sistemas…). Entram no resultado líquido em Resultados.</p></div>
            <div class="panel"><h2>Total do mês: ${brl(total)}</h2>${Object.keys(cats).length ? hbars(Object.entries(cats).sort((a, b) => b[1] - a[1]).map(([label, valor]) => ({ label, valor })), (x) => x.valor, brl) : '<p class="sub">Nenhuma despesa lançada neste mês.</p>'}</div>
          </div>
          <div class="cfields" style="margin-top:12px">${E.despesas.map((e) => `<div class="cf"><span class="k">${esc(e.categoria_label)}<br><span class="sub">${fmtDate(e.data)}</span></span><span class="v">${esc(e.descricao || '')}${e.vendedor_nome ? ` <span class="pill p-info">${esc(e.vendedor_nome)}</span>` : ''}${e.veiculo ? ` <span class="sub">${esc(e.veiculo)}</span>` : ''}<br><b>${brl(e.valor)}</b> ${e.pago ? '' : `<span class="pill ${e.data < today() ? 'p-bad' : 'p-warn'}">${e.data < today() ? 'vencida' : 'a pagar'}</span>`}</span><span class="btnrow" style="gap:4px">${e.pago ? '' : `<button class="btn sm" type="button" data-epay="${e.id}">Marcar pago</button>`}<button class="btn sm ghost danger" type="button" data-ed="${e.id}">Excluir</button></span></div>`).join('')}</div>
          <p class="note">Comissão de vendedor lançada aqui entra no resultado como comissão (e no ranking de vendedores), não como despesa fixa. A comissão também pode ser informada ao concluir a venda.</p>`;
      }
      if (gTab === 'contatos') body = await contatosHtml();
      if (gTab === 'pend') body = await pendHtml();
      if (gTab === 'parc') {
        body = `<div class="btnrow" style="margin-bottom:10px">${can('parceiros') ? '<button class="btn primary" type="button" id="ptNew">+ Novo parceiro</button>' : ''}</div>
          <div class="cfields">${P.partners.length ? P.partners.map((p) => `<div class="cf"><span class="k"><b>${esc(p.nome)}</b><br><span class="sub">${esc(p.tipo_label)}</span></span><span class="v">${esc(p.contato || '')} ${esc(p.whatsapp || '')}<br><span class="sub">${p.carros} carro(s) lá agora${p.endereco ? ' · ' + esc(p.endereco) : ''}</span></span><span class="btnrow" style="gap:6px">${p.wa ? `<a class="btn sm" href="https://wa.me/${p.wa}" target="_blank" rel="noopener">WhatsApp</a>` : ''}${can('parceiros') ? `<button class="btn sm" type="button" data-pe="${p.id}">Editar</button>` : ''}</span></div>`).join('') : '<div class="cf"><span class="v sub">Cadastre oficinas, funilarias, estética, lavador, lojas parceiras e despachante para saber onde cada carro está.</span></div>'}</div>`;
      }
      return `<div class="head"><div><h1>Gestão</h1><p>Estoque, margem, acompanhamento e preparação dos carros, documentos das vendas, pendências (multas, IPVA, restrições), contatos e despesas da loja. Clique no nome de um carro para ver os dados.</p></div></div>
        ${gestaoTabsHtml(gTab)}${body}`;
    },
    bind() {
      ligarGestaoTabs();
      $$('[data-loc]').forEach((b) => { b.onclick = () => locationModal(S.vehicles.find((v) => v.id === Number(b.dataset.loc))); });
      $$('[data-fin]').forEach((b) => { b.onclick = () => financeModal(Number(b.dataset.fin)); });
      $$('[data-pe]').forEach((b) => { b.onclick = () => partnerForm(PARTNERS.partners.find((p) => p.id === Number(b.dataset.pe))); });
      if ($('#ptNew')) $('#ptNew').onclick = () => partnerForm();
      if (gTab === 'contatos') contatosBind();
      if (gTab === 'pend') pendBind();
      $$('[data-df]').forEach((b) => { b.onclick = () => { docFiltro = b.dataset.df; X.render(); }; });
      $$('[data-doc]').forEach((b) => { b.onclick = () => docModal(X._docs.find((i) => i.id === Number(b.dataset.doc)), () => X.render()); });
      $$('[data-dm]').forEach((b) => { b.onclick = () => { const [y, m] = despMes.split('-').map(Number); despMes = new Date(Date.UTC(y, m - 1 + Number(b.dataset.dm), 1)).toISOString().slice(0, 7); X.render(); }; });
      if ($('#ex-c')) { const sx = () => { const c = $('#ex-c').value === 'comissao'; $$('.ex-com').forEach((e) => { e.hidden = !c; }); if (c && !$('#ex-t').value) $('#ex-t').placeholder = 'Ex.: comissão da venda do Onix'; }; $('#ex-c').onchange = sx; sx(); }
      if ($('#ex-add')) $('#ex-add').onclick = async () => {
        try { await api('POST', '/api/expenses', { data: $('#ex-d').value, categoria: $('#ex-c').value, descricao: $('#ex-t').value, valor: $('#ex-v').value, repetir: $('#ex-r').value, vendedor_id: $('#ex-vd').value, vehicle_id: $('#ex-vc').value, pago: $('#ex-p').checked }); toast('Despesa lançada'); X.render(); }
        catch (e) { $('#ex-err').textContent = e.message; $('#ex-err').hidden = false; }
      };
      $$('[data-epay]').forEach((b) => { b.onclick = async () => { await api('PUT', `/api/expenses/${b.dataset.epay}/pago`, {}); toast('Conta paga'); X.render(); }; });
      $$('[data-ed]').forEach((b) => { b.onclick = () => confirmBox('Excluir a despesa?', '', 'Excluir', async () => { await api('DELETE', `/api/expenses/${b.dataset.ed}`); X.render(); }, true); });
    },
  };

  /* ======================= Tela: Resultados ======================= */
  const R = { from: '', to: '', tipo: '', vendedor: '', origem: '', periodo: 'mes' };
  function periodRange(p) {
    const d = new Date(); const y = d.getFullYear(); const m = d.getMonth();
    const iso = (x) => x.toISOString().slice(0, 10);
    if (p === 'mes') return [iso(new Date(Date.UTC(y, m, 1))), iso(d)];
    if (p === 'anterior') return [iso(new Date(Date.UTC(y, m - 1, 1))), iso(new Date(Date.UTC(y, m, 0)))];
    if (p === '90') return [iso(new Date(Date.now() - 90 * 864e5)), iso(d)];
    if (p === 'ano') return [iso(new Date(Date.UTC(y, 0, 1))), iso(d)];
    if (p === '12m') return [iso(new Date(Date.UTC(y, m - 11, 1))), iso(d)];
    return [R.from, R.to];
  }
  X.views.resultados = {
    async html() {
      if (!can('gestao')) return '<div class="err">Seu usuário não tem acesso aos resultados.</div>';
      const [from, to] = periodRange(R.periodo);
      const q = new URLSearchParams({ from: from || '', to: to || '', tipo: R.tipo, vendedor: R.vendedor, origem: R.origem });
      const [d, sellers] = await Promise.all([api('GET', '/api/results?' + q), api('GET', '/api/team/sellers').catch(() => [])]);
      const k = d.kpis; const D = d.dre;
      const card = (l, v, e = '', cls = '') => `<div class="kpi"><span>${l}</span><b class="${cls}">${v}</b>${e ? `<em>${e}</em>` : ''}</div>`;
      const fin = can('financeiro');
      const neg = (x) => (x < 0 ? 'neg' : '');
      const grpTable = (rows, first) => (rows.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>${first}</th><th class="r">Vendas</th><th class="r">Dias médios</th>${fin ? '<th class="r">Ticket</th><th class="r">Lucro</th>' : ''}</tr></thead><tbody>${rows.map((g) => `<tr><td>${esc(g.label)}</td><td class="r">${g.qtd}</td><td class="r">${g.dias_medio}</td>${fin ? `<td class="r">${brl(g.ticket)}</td><td class="r ${neg(g.lucro)}">${brl(g.lucro)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="sub">Sem vendas no período.</p>');
      const dreRow = (l, v, cls = '') => `<tr class="${cls}"><td>${l}</td><td class="r ${neg(v)}">${brl(v)}</td></tr>`;
      return `<div class="head"><div><h1>Gestão</h1><p>Resultados de ${fmtDate(d.periodo.from)} a ${fmtDate(d.periodo.to)}</p></div>${fin ? `<a class="btn" href="/api/results.csv?${q}" download>Exportar vendas (planilha)</a>` : ''}</div>
        ${gestaoTabsHtml('res')}
        <div class="toolbar" style="flex-wrap:wrap;gap:8px">
          <div class="chips">${[['mes', 'Este mês'], ['anterior', 'Mês passado'], ['90', '90 dias'], ['ano', 'Este ano'], ['12m', '12 meses'], ['custom', 'Escolher']].map(([k2, l]) => `<button class="chip" type="button" data-rp="${k2}" aria-pressed="${R.periodo === k2}">${l}</button>`).join('')}</div>
          ${R.periodo === 'custom' ? `<input type="date" id="r-from" value="${esc(R.from)}" aria-label="De"> <input type="date" id="r-to" value="${esc(R.to)}" aria-label="Até">` : ''}
          <select id="r-tipo" aria-label="Propriedade"><option value="">Toda propriedade</option>${(S.me.options.propriedade || []).map((p) => `<option value="${p.key}" ${p.key === R.tipo ? 'selected' : ''}>${esc(p.label.split(' (')[0])}</option>`).join('')}</select>
          <select id="r-orig" aria-label="Origem"><option value="">Toda origem</option>${(S.me.options.origem || []).map((p) => `<option value="${p.key}" ${p.key === R.origem ? 'selected' : ''}>${esc(p.label)}</option>`).join('')}</select>
          <select id="r-vend" aria-label="Vendedor"><option value="">Todos os vendedores</option>${sellers.map((s) => `<option value="${s.id}" ${String(s.id) === String(R.vendedor) ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        </div>
        <div class="kpis">
          ${card('Vendidos', k.vendidos, `giro de ${k.giro}% do estoque`)}
          ${fin ? card('Faturamento', brl(k.faturamento), `ticket médio ${brl(k.ticket_medio)}`) : ''}
          ${fin ? card('Lucro das vendas', brl(k.lucro_liquido), `${pct(k.margem_media_pct)}% de margem · ${brl(k.lucro_medio)}/carro`, neg(k.lucro_liquido)) : ''}
          ${fin && k.vendas_em_troca ? card('Trocas no estoque', brl(k.trocas_estoque_valor), `${k.vendas_em_troca} carro(s) recebido(s) na troca ainda à venda`) : ''}
          ${fin ? card('Despesas da loja', brl(k.despesas_loja), 'lançadas em Gestão') : ''}
          ${fin ? card('Resultado líquido', brl(k.resultado), 'lucro das vendas − despesas', neg(k.resultado)) : ''}
          ${card('Tempo médio de venda', `${k.dias_medios_venda} dias`, 'da compra até a venda')}
          ${fin ? card('Desconto médio', `${pct(k.desconto_medio_pct)}%`, 'venda × preço anunciado') : ''}
          ${card('Estoque', k.estoque_qtd, fin ? `${brl(k.estoque_valor_venda)} em anúncios` : `${k.parados} parado(s)`)}
          ${fin ? card('Capital investido', brl(k.capital_investido), `${brl(k.custos_previstos)} previstos · lucro previsto ${brl(k.lucro_previsto_estoque)}`) : ''}
          ${card('Idade média do estoque', `${k.idade_media_estoque} dias`, `${k.parados} parado(s) ≥ ${d.parado_dias} dias · ${k.parados_60} ≥ 60`, k.parados ? 'warn' : '')}
          ${card('Documentos pendentes', k.docs_pendentes, `${k.docs_atrasados} com mais de 30 dias`, k.docs_atrasados ? 'neg' : '')}
          ${card('Fora do pátio', k.em_manutencao, `${k.consignados} consignado(s) no estoque`)}
        </div>
        <div class="grid2 eq" style="margin-top:6px">
          <div class="panel"><h2>Vendas nos últimos 12 meses</h2>${bars(d.meses, fin)}${fin ? '<p class="note">Número de carros por mês; abaixo, o lucro das vendas.</p>' : ''}</div>
          ${fin ? `<div class="panel"><h2>DRE do período</h2><table class="tbl dre"><tbody>
            ${dreRow('Receita das vendas', D.receita)}${D.retorno_financiamento ? dreRow('(+) Retorno de financiamento', D.retorno_financiamento) : ''}${dreRow('(−) Custo dos veículos (compra / repasse)', -D.custo_veiculos)}${dreRow('(−) Preparação e manutenção', -D.preparacao)}
            ${dreRow('= Lucro bruto', D.lucro_bruto, 'sub-t')}${dreRow('(−) Comissões de venda', -(D.comissoes + (D.comissoes_extra || 0)))}${dreRow('(−) Impostos sobre a venda', -D.impostos)}
            ${dreRow('= Lucro das vendas', D.lucro_operacoes, 'sub-t')}${D.despesas_categorias.map((c) => dreRow(`(−) ${esc(c.categoria)}`, -c.valor)).join('') || dreRow('(−) Despesas da loja', 0)}
            ${dreRow('= Resultado líquido', D.resultado, 'tot-t')}</tbody></table>
            <p class="note">Vendas com troca entram com o lucro na data da venda. O carro da troca entra no estoque com custo igual ao valor dado na troca, então o lucro não é contado duas vezes. ${D.receita_em_trocas ? `Da receita, ${brl(D.receita_em_trocas)} vieram em carros na troca.` : ''}</p>
            ${d.em_troca?.length ? `<p class="note">Trocas ainda no estoque: ${d.em_troca.slice(0, 5).map((x) => `<button class="vlink" type="button" data-vp="${x.troca_id}">${esc(x.troca_titulo)}</button> (da venda do <button class="vlink" type="button" data-vp="${x.id}">${esc(x.titulo)}</button>)`).join(' · ')}</p>` : ''}
            ${D.fora_do_calculo ? `<p class="note">${D.fora_do_calculo} venda(s) sem valor de compra ou de venda ficaram fora do DRE. Complete em "custos" na lista abaixo.</p>` : ''}</div>` : ''}
        </div>
        <div class="grid2 eq" style="margin-top:16px">
          <div class="panel"><h2>Tempo até vender</h2>${k.vendidos ? hbars(d.faixas_venda, (x) => x.qtd, (x) => `${x}`) : '<p class="sub">Sem vendas no período.</p>'}</div>
          <div class="panel"><h2>Idade do estoque</h2>${hbars(d.faixas_estoque, (x) => x.qtd, (x) => `${x}`)}${fin ? `<p class="note">Acima de 60 dias: ${brl(d.faixas_estoque.slice(4).reduce((s, f) => s + f.investido, 0))} investidos.</p>` : ''}</div>
        </div>
        <div class="grid2 eq" style="margin-top:16px">
          <div class="panel"><h2>Vendas por marca</h2>${grpTable(d.marcas, 'Marca')}</div>
          <div class="panel"><h2>Vendedores</h2>${d.vendedores.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>Vendedor</th><th class="r">Vendas</th><th class="r">Dias médios</th>${fin ? '<th class="r">Faturamento</th><th class="r">Lucro</th><th class="r">Comissão</th>' : ''}</tr></thead><tbody>${d.vendedores.map((g, i) => `<tr><td>${i === 0 ? '🏆 ' : ''}${esc(g.label)}</td><td class="r">${g.qtd}</td><td class="r">${g.dias_medio}</td>${fin ? `<td class="r">${brl(g.faturamento)}</td><td class="r ${neg(g.lucro)}">${brl(g.lucro)}</td><td class="r">${brl(g.comissao)}</td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="sub">Sem vendas no período.</p>'}</div>
        </div>
        <div class="grid2 eq" style="margin-top:16px">
          <div class="panel"><h2>Formas de pagamento</h2>${d.pagamentos.length ? hbars(d.pagamentos, (x) => x.qtd, (x) => `${x} venda${x > 1 ? 's' : ''}`) : '<p class="sub">Sem vendas no período.</p>'}</div>
          <div class="panel"><h2>Origem da compra</h2>${grpTable(d.origens, 'Origem')}</div>
        </div>
        ${fin && d.melhores.length ? `<div class="grid2 eq" style="margin-top:16px">
          <div class="panel"><h2>Maiores lucros</h2>${hbars(d.melhores, (x) => x.liquido, brl, (x) => x.titulo)}</div>
          <div class="panel"><h2>Menores lucros</h2>${d.piores.length ? hbars(d.piores, (x) => x.liquido, brl, (x) => x.titulo) : '<p class="sub">Poucas vendas para comparar.</p>'}</div>
        </div>` : ''}
        <div class="panel" style="margin-top:16px"><h2>Vendidos no período</h2>${d.vendidos.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th>Venda</th><th>Vendedor / pagamento</th><th class="r">Dias</th>${fin ? '<th class="r">Valor</th><th class="r">Compra</th><th class="r">Custos</th><th class="r">Líquido</th><th></th>' : ''}</tr></thead><tbody>${d.vendidos.map((l) => `<tr><td><button class="vlink" type="button" data-vp="${l.id}">${esc(l.titulo)}</button><br><span class="sub">${esc(l.placa || '')} · ${esc(l.origem_label)}</span></td><td>${fmtDate(l.vendido_em)}<br><span class="sub">${esc(l.comprador || '')}</span></td><td>${esc(l.vendedor || '—')}<br><span class="sub">${esc(l.pagamento)}</span></td><td class="r">${l.dias}</td>${fin ? `<td class="r">${l.venda ? brl(l.venda) : '—'}</td><td class="r">${l.base ? brl(l.base) : '<span class="pill p-warn">informar</span>'}</td><td class="r">${brl(l.custos)}</td><td class="r ${neg(l.liquido)}">${l.liquido !== null ? `${brl(l.liquido)}<br><span class="sub">${pct(l.margem_pct)}%</span>` : '—'}${l.em_troca ? '<br><span class="pill p-info" title="O carro recebido na troca ainda está no estoque">🔁 com troca</span>' : ''}</td><td><button class="btn sm ghost" type="button" data-fin="${l.id}">custos</button></td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="sub">Nenhuma venda no período.</p>'}</div>
        <div class="panel" style="margin-top:16px"><h2>Estoque mais antigo</h2>${d.estoque.length ? `<div class="table-wrap"><table class="tbl"><thead><tr><th>Veículo</th><th class="r">Dias</th>${fin ? '<th class="r">Anúncio</th><th class="r">FIPE</th><th class="r">Investido</th><th class="r">Lucro previsto</th>' : ''}<th>Onde</th></tr></thead><tbody>${d.estoque.slice(0, 10).map((e) => `<tr><td><button class="vlink" type="button" data-vp="${e.id}">${esc(e.titulo)}</button><br><span class="sub">${esc(e.placa || '')} · ${esc(e.tipo_label.split(' (')[0])}</span></td><td class="r ${e.parado ? 'warn' : ''}">${e.dias}</td>${fin ? `<td class="r">${brl(e.preco)}</td><td class="r">${e.fipe ? brl(e.fipe) : '—'}</td><td class="r">${brl(e.investido)}</td><td class="r ${neg(e.lucro_previsto)}">${e.lucro_previsto !== null ? brl(e.lucro_previsto) : '—'}</td>` : ''}<td>${esc(e.local || 'Pátio')}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Estoque vazio.</p>'}</div>`;
    },
    bind() {
      ligarGestaoTabs();
      $$('[data-rp]').forEach((b) => { b.onclick = () => { R.periodo = b.dataset.rp; if (R.periodo === 'custom' && !R.from) [R.from, R.to] = periodRange('mes'); X.render(); }; });
      if ($('#r-from')) { $('#r-from').onchange = () => { R.from = $('#r-from').value; X.render(); }; $('#r-to').onchange = () => { R.to = $('#r-to').value; X.render(); }; }
      $('#r-tipo') && ($('#r-tipo').onchange = () => { R.tipo = $('#r-tipo').value; X.render(); });
      $('#r-orig') && ($('#r-orig').onchange = () => { R.origem = $('#r-orig').value; X.render(); });
      $('#r-vend') && ($('#r-vend').onchange = () => { R.vendedor = $('#r-vend').value; X.render(); });
      $$('[data-fin]').forEach((b) => { b.onclick = () => financeModal(Number(b.dataset.fin)); });
    },
  };

  /* ======================= Tela: Importar planilha ======================= */
  let IMP = null;
  X.views.importar = {
    async html() {
      return `<div class="head"><div><h1>Importar estoque</h1><p>Cadastre muitos carros de uma vez a partir de uma planilha do Excel (.xlsx) ou CSV.</p></div></div>
        <div class="panel">
          <ol class="steps-list">
            <li>Baixe o modelo: <a class="btn sm" href="/api/import/modelo.xlsx">Excel (.xlsx)</a> <a class="btn sm" href="/api/import/modelo.csv">CSV</a> <span class="note">ou use a sua planilha: o GiroAuto reconhece colunas como Marca, Modelo, Ano, KM, Preço/Valor, Placa, Cor, Câmbio.</span></li>
            <li><label class="drop" style="padding:14px;display:block"><b>Escolher a planilha</b><input type="file" id="impFile" accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" hidden></label></li>
            <li>Confira a prévia e clique em Importar. Os carros entram como rascunho: depois é só adicionar as fotos (pelo celular, em Cadastro rápido, é bem ágil).</li>
          </ol>
          <div class="err" id="impErr" hidden></div>
          <div id="impPrev">${IMP ? previewHtml(IMP) : ''}</div>
        </div>`;
    },
    bind() {
      $('#impFile').onchange = async () => {
        const fd = new FormData(); fd.append('planilha', $('#impFile').files[0]);
        $('#impErr').hidden = true; $('#impPrev').innerHTML = '<div class="loading">Lendo a planilha…</div>';
        try { IMP = await api('POST', '/api/import/preview', fd); $('#impPrev').innerHTML = previewHtml(IMP); bindImport(); }
        catch (e) { $('#impPrev').innerHTML = ''; $('#impErr').textContent = e.message; $('#impErr').hidden = false; }
      };
      bindImport();
    },
  };
  function previewHtml(p) {
    const ok = p.linhas.filter((l) => l.ok).length;
    return `<h3 class="dest-h">Colunas reconhecidas</h3><p class="note">${p.colunas.map((c) => c.campo ? `<b>${esc(c.planilha)}</b> → ${esc(c.campo)}` : `<s>${esc(c.planilha)}</s> (ignorada)`).join(' · ')}</p>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>Placa</th><th>Veículo</th><th>Ano</th><th class="r">KM</th><th class="r">Preço</th><th>Situação</th><th>Avisos</th></tr></thead><tbody>
      ${p.linhas.slice(0, 300).map((l) => `<tr class="${l.ok ? '' : 'bad'}"><td>${esc(l.placa)}</td><td>${esc(l.marca)} ${esc(l.modelo)} <span class="sub">${esc(l.versao)}</span></td><td>${esc(l.ano_fab || '')}/${esc(l.ano_modelo || '')}</td><td class="r">${intl(l.km)}</td><td class="r">${l.preco ? brl(l.preco) : '—'}</td><td>${esc(l.proprietario_tipo)}</td><td>${l.problemas.map((x) => `<span class="pill ${l.ok ? 'p-warn' : 'p-bad'}">${esc(x)}</span>`).join(' ')}</td></tr>`).join('')}</tbody></table></div>
      <div class="form-foot"><span class="note">${ok} de ${p.linhas.length} linha(s) prontas para importar. Placas já cadastradas são puladas.</span><button class="btn primary" id="impGo" type="button" ${ok ? '' : 'disabled'}>Importar ${ok} veículo(s)</button></div>`;
  }
  function bindImport() {
    const b = $('#impGo'); if (!b) return;
    b.onclick = async () => {
      b.disabled = true; b.textContent = 'Importando…';
      try { const r = await api('POST', '/api/import/commit', { linhas: IMP.linhas.filter((l) => l.ok) }); IMP = null; await X.loadVehicles(); toast(`${r.importados} veículo(s) importado(s)${r.pulados ? `, ${r.pulados} pulado(s)` : ''}.`, 7000); X.go('estoque'); }
      catch (e) { toast(e.message, 7000); b.disabled = false; b.textContent = 'Importar'; }
    };
  }

  /* ======================= Tela: Cadastro rápido (celular) ======================= */
  let Q = null;
  X.views.rapido = {
    async html() {
      Q = Q || { files: [] };
      const cel = isMobile();
      return `<div class="quick">
        <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap"><h1 style="margin-right:auto">Novo veículo</h1><button class="linkbtn" type="button" id="q-full" title="Todos os campos de uma vez: custos, proprietário, destaques e gestão">Formulário completo ›</button></div>
        <p class="note" style="margin-top:0">Placa, km, preço e fotos. O resto dá para completar depois, em <b>Completar cadastro</b>.</p>
        <div class="f"><label for="q-placa">1. Placa</label><div class="platebar" style="margin:0"><input id="q-placa" maxlength="8" placeholder="ABC1D23" style="text-transform:uppercase;font-size:22px;font-family:var(--f-mono)" value="${esc(Q.placa || '')}"><button class="btn primary" id="q-go" type="button">Buscar</button></div></div>
        <div id="plateInfo"></div>
        <div class="fields" id="q-fields">
          <div class="f"><label for="v-marca">Marca</label><input id="v-marca" value="${esc(Q.marca || '')}"></div>
          <div class="f"><label for="v-modelo">Modelo</label><input id="v-modelo" value="${esc(Q.modelo || '')}"></div>
          <div class="f w6"><label for="v-versao">Versão</label><input id="v-versao" value="${esc(Q.versao || '')}"></div>
          <div class="f"><label for="v-ano_fab">Ano fab.</label><input id="v-ano_fab" inputmode="numeric" maxlength="4" value="${esc(Q.ano_fab || '')}"></div>
          <div class="f"><label for="v-ano_modelo">Ano modelo</label><input id="v-ano_modelo" inputmode="numeric" maxlength="4" value="${esc(Q.ano_modelo || '')}"></div>
          <div class="f"><label for="v-cor">Cor</label><select id="v-cor"><option value="">—</option>${S.me.options.cores.map((c) => `<option ${c === Q.cor ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="f"><label for="v-combustivel">Combustível</label><select id="v-combustivel">${S.me.options.combustiveis.map((c) => `<option ${c === (Q.combustivel || 'Flex') ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="f"><label for="v-cambio">Câmbio</label><select id="v-cambio"><option value="">—</option>${S.me.options.cambios.map((c) => `<option ${c === Q.cambio ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>
          <div class="f"><label for="v-fipe">FIPE</label><input id="v-fipe" inputmode="numeric" value="${esc(Q.fipe || '')}"></div>
          <input type="hidden" id="v-placa" value="${esc(Q.placa || '')}"><input type="hidden" id="v-fipe_codigo"><input type="hidden" id="v-fipe_ref"><input type="hidden" id="v-municipio_placa">
          <div class="f"><label for="q-km">2. Quilometragem</label><input id="q-km" inputmode="numeric" style="font-size:20px" value="${esc(Q.km || '')}"></div>
          <div class="f"><label for="q-preco">3. Preço (R$)</label><input id="q-preco" inputmode="numeric" style="font-size:20px" value="${esc(Q.preco || '')}"></div>
        </div>
        ${cel ? `<label class="btn primary big" style="margin-top:12px">📷 4. Tirar fotos (${Q.files.length})<input type="file" id="q-cam" accept="image/*" capture="environment" multiple hidden></label>
        <label class="btn" style="margin-top:6px">Escolher da galeria<input type="file" id="q-gal" accept="image/*" multiple hidden></label>`
        : `<label class="drop" id="q-drop" style="margin-top:12px"><b>4. Fotos (${Q.files.length})</b> · arraste aqui ou clique para escolher<input type="file" id="q-gal" accept="image/*" multiple hidden></label>`}
        <div class="photos" id="q-ph">${Q.files.map((f, i) => `<div class="ph ${i === 0 ? 'cover' : ''}"><img src="${f.preview}" alt="">${i === 0 ? '<span class="tag">CAPA</span>' : ''}<div class="tools"><span></span><button type="button" data-qr="${i}">Remover</button></div></div>`).join('')}</div>
        <div class="err" id="q-err" hidden></div>
        <button class="btn primary big" id="q-save" type="button" style="margin-top:12px">5. Salvar veículo</button>
        <p class="note">Depois dá para completar destaques, descrição e proprietário em Editar.</p>
      </div>`;
    },
    bind() {
      const keep = () => { ['marca', 'modelo', 'versao', 'ano_fab', 'ano_modelo', 'cor', 'combustivel', 'cambio', 'fipe'].forEach((k) => { Q[k] = $('#v-' + k).value; }); Q.placa = $('#q-placa').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); Q.km = $('#q-km').value; Q.preco = $('#q-preco').value; };
      $('#q-go').onclick = async () => { keep(); $('#v-placa').value = Q.placa; const d = await plateSearch(Q.placa, $('#q-go')); if (d) keep(); };
      const add = (files) => { keep(); [...files].forEach((f) => Q.files.push({ file: f, preview: URL.createObjectURL(f) })); X.render(); };
      if ($('#q-cam')) $('#q-cam').onchange = () => add($('#q-cam').files);
      $('#q-gal').onchange = () => add($('#q-gal').files);
      const qd = $('#q-drop');
      if (qd) {
        qd.ondragover = (e) => { e.preventDefault(); qd.classList.add('over'); };
        qd.ondragleave = () => qd.classList.remove('over');
        qd.ondrop = (e) => { e.preventDefault(); qd.classList.remove('over'); add([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'))); };
      }
      $('#q-placa').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#q-go').click(); } };
      // leva o que já foi digitado (e as fotos escolhidas) para o formulário completo
      $('#q-full').onclick = () => {
        keep();
        S.draft = { id: null, marca: Q.marca || '', modelo: Q.modelo || '', versao: Q.versao || '', ano_fab: Q.ano_fab || '', ano_modelo: Q.ano_modelo || '', km: Q.km || '', preco: Q.preco || '', fipe: Q.fipe || '',
          placa: Q.placa || '', cor: Q.cor || '', cor_interna: 'Preto', cambio: Q.cambio || '', combustivel: Q.combustivel || 'Flex', carroceria: '', descricao: '', organico: true, catalogo: false,
          photos: [], status: 'rascunho', destaques: [], preco_oferta: '' };
        S.pendingFiles = [...Q.files];
        Q = null;
        location.hash = 'novo';
      };
      $$('[data-qr]').forEach((b) => { b.onclick = () => { keep(); Q.files.splice(Number(b.dataset.qr), 1); X.render(); }; });
      $('#q-save').onclick = async () => {
        keep();
        const btn = $('#q-save'); btn.disabled = true; btn.textContent = 'Salvando…';
        try {
          const body = { marca: Q.marca, modelo: Q.modelo, versao: Q.versao, ano_fab: Q.ano_fab, ano_modelo: Q.ano_modelo, cor: Q.cor, combustivel: Q.combustivel, cambio: Q.cambio, fipe: Q.fipe, placa: Q.placa, km: Q.km, preco: Q.preco,
            fipe_codigo: $('#v-fipe_codigo').value, fipe_ref: $('#v-fipe_ref').value, municipio_placa: $('#v-municipio_placa').value, cor_interna: 'Preto' };
          let v = await api('POST', '/api/vehicles', body);
          for (let i = 0; i < Q.files.length; i += 5) {
            const fd = new FormData(); Q.files.slice(i, i + 5).forEach((f) => fd.append('fotos', f.file, f.file.name || 'foto.jpg'));
            v = await api('POST', `/api/vehicles/${v.id}/photos`, fd);
          }
          await api('POST', `/api/vehicles/${v.id}/ready`).catch(() => null);
          Q = null; await X.loadVehicles(); toast('Veículo cadastrado!', 5000); location.hash = 'editar-' + v.id;
        } catch (e) { $('#q-err').textContent = e.message; $('#q-err').hidden = false; btn.disabled = false; btn.textContent = '5. Salvar veículo'; }
      };
    },
  };

  /* ======================= Configurações: equipe, fotos, agenda, gestão, app ======================= */
  async function ctConfigPanel() {
    const box = $('#cfgCt'); if (!box) return;
    const L = await api('GET', '/api/store/contrato').catch(() => null);
    if (!L) { box.remove(); return; }
    const ok = can('config');
    const f = (k, l, w, ph = '') => `<div class="f ${w}"><label for="ctl-${k}">${l}</label><input id="ctl-${k}" data-ctl="${k}" value="${esc(L[k] || '')}" placeholder="${esc(ph)}" ${ok ? '' : 'disabled'}></div>`;
    box.querySelector('.loading').outerHTML = `<div class="fields">${f('razao_social', 'Razão social', 'w6', 'Ex.: Topcar Comércio de Veículos Ltda')}${f('cnpj', 'CNPJ', '', '00.000.000/0000-00')}${f('representante', 'Representante legal', '', 'quem assina pela loja')}${f('representante_cpf', 'CPF do representante', '')}${f('endereco', 'Endereço completo (para o contrato)', 'w3')}${f('foro', 'Foro (comarca)', 'w3')}</div>
      ${ok ? '<div class="form-foot"><button class="btn primary" type="button" id="ctl-save">Salvar dados para contratos</button></div>' : ''}`;
    if ($('#ctl-save')) $('#ctl-save').onclick = async () => {
      const body = Object.fromEntries($$('[data-ctl]').map((i) => [i.dataset.ctl, i.value]));
      try { await api('PUT', '/api/store/contrato', body); toast('Dados para contratos salvos'); } catch (e) { toast(e.message); }
    };
  }

  async function enhanceConfig() {
    const col = $('#main .grid2 > .stack');
    if (!col || $('#cfgV2')) return;
    col.insertAdjacentHTML('beforeend', '<div id="cfgV2" class="stack"><div class="loading">Carregando…</div></div>');
    const [sch, fot, team] = await Promise.all([
      api('GET', '/api/store/schedule').catch(() => null), api('GET', '/api/store/photos').catch(() => null), owner() ? api('GET', '/api/team').catch(() => null) : null,
    ]);
    setTimeout(ctConfigPanel, 0);
    setTimeout(vozConfigPanel, 0);
    const st = S.me.store;
    const dias = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const cfgOk = can('config');
    $('#cfgV2').innerHTML = `
      ${team ? `<div class="panel" id="cfgTeam"><h2>Equipe</h2><p class="lead">${team.users.length - 1} vendedor(es) cadastrado(s). Cadastro, acessos e permissões ficam no menu <b>Equipe</b>.</p><div class="btnrow"><a class="btn" href="#equipe">Abrir Equipe</a></div></div>` : ''}
      <div class="panel" id="cfgCt"><h2>Dados da loja para contratos</h2><p class="lead">Usados no cabeçalho e nas assinaturas dos contratos. Nome, cidade e telefone vêm do cadastro da loja; aqui ficam os dados jurídicos. Também dá para ajustar em cada contrato.</p><div class="loading">Carregando…</div></div>
      <div class="panel"><h2>Minha senha</h2>
        <div class="fields"><div class="f"><label for="pw-a">Senha atual</label><input id="pw-a" type="password" autocomplete="current-password"></div><div class="f"><label for="pw-n">Nova senha</label><input id="pw-n" type="password" autocomplete="new-password" placeholder="mínimo 8 caracteres"></div><div class="f" style="align-self:end"><button class="btn" type="button" id="pw-ok">Trocar senha</button></div></div></div>
      <div class="panel"><h2>Republicação agendada</h2>
        ${sch?.pub_mode !== 'extensao' ? '<div class="infobox">Funciona com a publicação automática (extensão do Chrome). Ative em <b>Publicação no Marketplace</b>, nesta página.</div>' : ''}
        <p class="lead">Nos dias e horários escolhidos, a extensão republica sozinha os carros com ${S.me.republish_days}+ dias de anúncio (ou com oferta nova), respeitando o limite diário. <b>Sem nenhum clique</b>, desde que o computador fique ligado, com o Chrome aberto e logado no Facebook.</p>
        <label class="check"><input type="checkbox" id="sc-on" ${sch?.ativo ? 'checked' : ''} ${cfgOk ? '' : 'disabled'}><div><b>Ativar republicação agendada</b><span>${sch?.prontos || 0} carro(s) prontos para republicar agora.</span></div></label>
        <div class="chips" style="margin:10px 0">${dias.map((d, i) => `<label class="chip"><input type="checkbox" data-sd="${i}" ${sch?.dias.includes(i) ? 'checked' : ''} ${cfgOk ? '' : 'disabled'}> ${d}</label>`).join('')}</div>
        <div class="fields">
          <div class="f w3"><label for="sc-h">Horários (separe por vírgula)</label><input id="sc-h" value="${esc((sch?.horarios || []).join(', '))}" placeholder="09:00, 15:00" ${cfgOk ? '' : 'disabled'}></div>
          <div class="f w3"><label for="sc-n">Carros por horário</label><input id="sc-n" inputmode="numeric" value="${esc(sch?.por_vez || 3)}" ${cfgOk ? '' : 'disabled'}><span class="hint">Limite diário atual: ${sch?.daily_limit || st.daily_limit} publicações.</span></div>
        </div>
        ${cfgOk ? '<div class="form-foot"><button class="btn primary" type="button" id="sc-save">Salvar agenda</button></div>' : ''}</div>
      <div class="panel"><h2>Fotos prontas</h2><p class="lead">Opções aplicadas às fotos novas, no envio. Nada disso vem ligado.</p>
        <label class="check"><input type="checkbox" id="fo-r" ${fot?.reduzir ? 'checked' : ''} ${cfgOk ? '' : 'disabled'}><div><b>Reduzir o tamanho das fotos</b><span>Até ${fot?.max_lado || 1600} px no lado maior, em JPEG. Fotos mais leves sobem mais rápido.</span></div></label>
        <label class="check" style="margin-top:8px"><input type="checkbox" id="fo-w" ${fot?.marca_dagua ? 'checked' : ''} ${cfgOk ? '' : 'disabled'}><div><b>Marca d'água com o logo da loja</b><span>O logo vai no canto escolhido de cada foto nova.</span></div></label>
        <div class="fields" style="margin-top:8px">
          <div class="f w3"><label>Logo da loja</label>${fot?.logo_url ? `<img src="${esc(fot.logo_url)}" alt="Logo" style="max-height:60px;max-width:180px;background:repeating-conic-gradient(#ddd 0 25%,#fff 0 50%) 0 0/12px 12px;border-radius:6px">` : '<span class="sub">Nenhum logo enviado.</span>'}${cfgOk ? '<label class="btn sm" style="margin-top:6px">Enviar logo (PNG transparente)<input type="file" id="fo-logo" accept="image/png,image/jpeg,image/webp" hidden></label>' : ''}</div>
          <div class="f"><label for="fo-pos">Posição</label><select id="fo-pos" ${cfgOk ? '' : 'disabled'}>${opt([['inferior_direita', 'Inferior direita'], ['inferior_esquerda', 'Inferior esquerda'], ['superior_direita', 'Superior direita'], ['superior_esquerda', 'Superior esquerda'], ['centro', 'Centro']], fot?.posicao)}</select></div>
          <div class="f"><label for="fo-op">Opacidade (%)</label><input id="fo-op" inputmode="numeric" value="${esc(fot?.opacidade || 70)}" ${cfgOk ? '' : 'disabled'}></div>
        </div>
        <p class="note">Desfocar a placa: no cadastro do veículo, toque em <b>Desfocar</b> na foto e arraste sobre a placa.</p>
        ${cfgOk ? '<div class="form-foot"><button class="btn primary" type="button" id="fo-save">Salvar opções de fotos</button></div>' : ''}</div>
      <div class="panel"><h2>Gestão</h2>
        <div class="fields">
          <div class="f w3"><label for="g-dias">Avisar carro parado após (dias)</label><input id="g-dias" inputmode="numeric" value="${esc(st.parado_dias || 25)}" ${cfgOk ? '' : 'disabled'}></div>
          <div class="f w3"><label for="g-imp">Impostos sobre a venda (%)</label><input id="g-imp" inputmode="decimal" value="${esc(String(st.impostos_pct || 0).replace('.', ','))}" ${cfgOk ? '' : 'disabled'}><span class="hint">Descontado no lucro líquido.</span></div>
        </div>
        ${cfgOk ? '<div class="form-foot"><button class="btn primary" type="button" id="g-save">Salvar</button></div>' : ''}</div>
      <div class="panel"><h2>Painel na TV da loja</h2><p class="lead">Mostra os carros disponíveis em tela cheia, trocando a cada 10 segundos, com preço e QR code. Atualiza sozinho.</p>
        <div class="cfields"><div class="cf"><span class="k">Endereço</span><span class="v" style="font-size:12.5px;word-break:break-all">${esc(location.origin)}/tv/${esc(st.slug)}</span><a class="btn sm" href="/tv/${esc(st.slug)}" target="_blank" rel="noopener">Abrir</a></div></div>
        <p class="note">Abra no computador ou TV box ligado ao monitor e clique uma vez na tela para tela cheia.</p></div>
      <div class="panel"><h2>App no celular</h2><p class="lead">Instale o GiroAuto na tela inicial do celular para cadastrar no pátio com a câmera.</p>
        <div class="btnrow">${X.installEvt ? '<button class="btn primary" id="appInstall" type="button">Instalar app</button>' : '<span class="note">No celular: abra este painel no Chrome (Android) e toque em <b>⋮ &gt; Instalar app</b>, ou no Safari (iPhone) em <b>Compartilhar &gt; Adicionar à Tela de Início</b>.</span>'}</div></div>`;
    // Equipe
    $('#pw-ok').onclick = async () => {
      try { await api('PUT', '/api/me/password', { atual: $('#pw-a').value, nova: $('#pw-n').value }); $('#pw-a').value = ''; $('#pw-n').value = ''; toast('Senha trocada'); }
      catch (e) { toast(e.message, 6000); }
    };
    if ($('#sc-save')) $('#sc-save').onclick = async () => {
      try {
        await api('PUT', '/api/store/schedule', { ativo: $('#sc-on').checked, dias: $$('[data-sd]').filter((c) => c.checked).map((c) => Number(c.dataset.sd)), horarios: $('#sc-h').value.split(/[,;\s]+/).filter(Boolean).map((h) => (h.length === 4 ? '0' + h : h)), por_vez: $('#sc-n').value });
        toast('Agenda salva');
      } catch (e) { toast(e.message, 6000); }
    };
    if ($('#fo-save')) $('#fo-save').onclick = async () => {
      try { await api('PUT', '/api/store/photos', { reduzir: $('#fo-r').checked, marca_dagua: $('#fo-w').checked, posicao: $('#fo-pos').value, opacidade: $('#fo-op').value }); toast('Opções de fotos salvas'); }
      catch (e) { toast(e.message, 6000); }
    };
    if ($('#fo-logo')) $('#fo-logo').onchange = async () => {
      const fd = new FormData(); fd.append('logo', $('#fo-logo').files[0]);
      try { await api('POST', '/api/store/logo', fd); toast('Logo enviado'); X.render(); } catch (e) { toast(e.message, 6000); }
    };
    if ($('#g-save')) $('#g-save').onclick = async () => {
      try { const r = await api('PUT', '/api/store/gestao', { parado_dias: $('#g-dias').value, impostos_pct: $('#g-imp').value }); Object.assign(S.me.store, r); toast('Ajustes de gestão salvos'); }
      catch (e) { toast(e.message, 6000); }
    };
    waConfigPanel();
    if ($('#appInstall')) $('#appInstall').onclick = async () => { X.installEvt.prompt(); await X.installEvt.userChoice; X.installEvt = null; };
    if (S.me.user.is_admin) iaPanel();
    cfgOrganize();
  }

  /* ---- Configurações organizadas em abas (v2.10.1) ---- */
  const CFG = { tab: 'loja' };
  const CFG_TABS = [
    ['loja', 'Loja e equipe', /^(Loja|Equipe|Dados da loja|Gestão|Painel na TV|Logo|Imagem para divulga)/i],
    ['publicacao', 'Publicação e fotos', /^(Facebook e Instagram|Publicação no Marketplace|Extensão do Chrome|Republicação|Fotos prontas|Grupos de repasse|Repasse)/i],
    ['mensagens', 'WhatsApp', /^WhatsApp/i],
    ['conta', 'Minha conta', /^(Minha senha|App no celular|Comandos de voz)/i],
    ['sistema', 'Sistema (administrador)', /^(Inteligência artificial|Imagens com IA|Armazenamento|App da Meta|App do Instagram)/i],
  ];
  function cfgCat(panel) {
    const t = (panel.querySelector('h2')?.textContent || '').trim();
    return (CFG_TABS.find(([, , re]) => re.test(t)) || ['loja'])[0];
  }
  function cfgApply() {
    const main = $('#main'); if (!main || S.view !== 'config') return;
    for (const p of $$('.panel', main)) {
      if (p.parentElement?.closest('.panel')) continue;
      const cat = p.dataset.cfg || (p.dataset.cfg = cfgCat(p));
      const show = cat === CFG.tab;
      if (show && p.dataset.cfgHidden) { p.hidden = false; delete p.dataset.cfgHidden; }
      if (!show && !p.hidden) { p.hidden = true; p.dataset.cfgHidden = '1'; }
    }
    $$('[data-cfgt]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.cfgt === CFG.tab)));
  }
  function cfgOrganize() {
    const head = $('#main .head'); if (!head || $('#cfgTabs')) return;
    const tabs = CFG_TABS.filter(([k]) => k !== 'sistema' || S.me.user.is_admin);
    head.querySelector('p') && (head.querySelector('p').textContent = 'Escolha o assunto abaixo.');
    head.insertAdjacentHTML('afterend', `<div class="chips tabs" id="cfgTabs" style="margin:6px 0 14px">${tabs.map(([k, l]) => `<button class="chip" type="button" data-cfgt="${k}">${l}</button>`).join('')}</div>`);
    $$('[data-cfgt]').forEach((b) => { b.onclick = () => { CFG.tab = b.dataset.cfgt; cfgApply(); }; });
    cfgApply();
    // Painéis que chegam depois (carregados em segundo plano) entram na aba certa.
    const mo = new MutationObserver(() => { clearTimeout(CFG.t); CFG.t = setTimeout(cfgApply, 30); });
    mo.observe($('#main'), { childList: true, subtree: true });
    CFG.mo?.disconnect(); CFG.mo = mo;
  }

  /* ---- Inteligência artificial (administrador do sistema) ---- */
  async function iaPanel() {
    const col = $('#main .grid2 > .stack:last-child') || $('#main .grid2 > .stack');
    if (!col || $('#cfgIa')) return;
    const [C, A] = await Promise.all([api('GET', '/api/admin/ai-chat').catch(() => null), api('GET', '/api/admin/ai').catch(() => null)]);
    if (!C || $('#cfgIa')) return;
    const prov = A?.provider || 'manual';
    const opt = (k, t, d) => `<label class="check"><input type="radio" name="ia-prov" value="${k}" ${prov === k ? 'checked' : ''}><div><b>${t}</b><span>${d}</span></div></label>`;
    col.insertAdjacentHTML('afterbegin', `<div class="panel" id="cfgIa"><h2>Inteligência artificial</h2>
      <h4 style="margin:0">Assistente de vendas e leitura de e-mails (texto)</h4>
      ${C.configured ? `<div class="okbox">Configurada${C.propria ? '' : ' (usando a chave das imagens)'}. O assistente do site está conversando com IA.</div>` : '<div class="warnbox">Sem chave: o assistente do site está no modo roteiro (só pede nome e WhatsApp).</div>'}
      <ol class="note" style="padding-left:18px;display:flex;flex-direction:column;gap:4px;margin:4px 0 8px">
        <li>Abra <a class="link" href="https://aistudio.google.com/apikey" target="_blank" rel="noopener">aistudio.google.com/apikey</a> com uma conta Google e clique em <b>Criar chave de API</b>.</li>
        <li>Copie a chave (começa com <b>AIza</b>), cole abaixo e salve. O plano gratuito do Google já atende o assistente; com muito movimento, ative o faturamento no AI Studio para tirar os limites diários.</li>
        <li>Clique em <b>Testar</b>. Pronto: vale para todas as lojas.</li>
      </ol>
      <div class="fields">
        <div class="f w3"><label for="ia-k">Chave da API do Google (texto)</label><input id="ia-k" type="password" autocomplete="new-password" placeholder="${C.propria ? '•••••••• (guardada)' : 'AIza…'}"></div>
        <div class="f w3"><label for="ia-m">Modelo (opcional)</label><input id="ia-m" value="${esc(C.model || '')}" placeholder="gemini-flash-latest"></div>
      </div>
      <p class="note">No plano gratuito, o Google pode usar o conteúdo das conversas para melhorar os produtos dele. Para lojas com muitos dados de clientes, prefira ativar o faturamento.</p>
      <div class="form-foot">${C.propria ? '<button class="btn ghost danger" type="button" id="ia-rm">Remover chave</button>' : ''}<button class="btn" type="button" id="ia-t">Testar</button><button class="btn primary" type="button" id="ia-s">Salvar</button></div>
      <h4 style="margin:14px 0 0">Fotos do carro no estacionamento (imagens)</h4>
      <div class="modes">
        ${opt('manual', 'Grátis, à mão (ChatGPT ou Gemini)', 'O painel entrega a foto e a instrução prontas; você gera no ChatGPT/Gemini gratuitos e envia o resultado.')}
        ${opt('pollinations', 'Automático com cota grátis (Pollinations)', 'Gera sozinho com a cota gratuita diária da Pollinations.')}
        ${opt('gemini', 'Automático pago (Google Gemini)', 'Melhor qualidade. Cerca de R$ 0,75 por carro; exige faturamento ativo na chave do Google.')}
      </div>
      <div class="fields" id="ia-imgk">
        <div class="f w3" data-p="pollinations"><label for="ia-pk">Chave da Pollinations</label><input id="ia-pk" type="password" autocomplete="new-password" placeholder="${A?.pollinations?.configured ? '•••••••• (guardada)' : 'sk_…'}"></div>
        <div class="f w3" data-p="gemini"><label for="ia-gk">Chave do Google para imagens</label><input id="ia-gk" type="password" autocomplete="new-password" placeholder="${A?.gemini?.configured ? '•••••••• (guardada)' : 'AIza… (com faturamento)'}"></div>
      </div>
      <label class="check"><input type="checkbox" id="ia-auto" ${A?.auto ? 'checked' : ''}><div><b>Gerar sozinho para cada veículo</b><span>Desmarcado, a loja gera quando quiser, no cadastro do veículo.</span></div></label>
      <div class="form-foot"><button class="btn primary" type="button" id="ia-is">Salvar imagens</button></div>
    </div>`);
    const showK = () => { const v = $('input[name="ia-prov"]:checked')?.value; $$('#ia-imgk [data-p]').forEach((d) => { d.hidden = d.dataset.p !== v; }); };
    $$('input[name="ia-prov"]').forEach((r) => { r.onchange = showK; }); showK();
    const reload = () => { $('#cfgIa')?.remove(); iaPanel(); };
    $('#ia-s').onclick = async () => { try { await api('PUT', '/api/admin/ai-chat', { key: $('#ia-k').value || undefined, model: $('#ia-m').value }); toast('IA do assistente salva'); reload(); } catch (e) { toast(e.message, 7000); } };
    $('#ia-t').onclick = async () => { try { const r = await api('POST', '/api/admin/ai-chat/test', {}); toast(`IA respondeu: "${r.resposta}"`, 6000); } catch (e) { toast(e.message, 8000); } };
    if ($('#ia-rm')) $('#ia-rm').onclick = async () => { await api('PUT', '/api/admin/ai-chat', { remover: true }); toast('Chave removida'); reload(); };
    $('#ia-is').onclick = async () => {
      const provider = $('input[name="ia-prov"]:checked').value;
      try { await api('PUT', '/api/admin/ai', { provider, gemini_key: $('#ia-gk').value || undefined, pollinations_key: $('#ia-pk').value || undefined, auto: $('#ia-auto').checked }); toast('Imagens com IA salvas'); reload(); }
      catch (e) { toast(e.message, 7000); }
    };
  }

  function userModal(u, team) {
    const perms = Object.entries(team.perms);
    const has = (p) => (u ? u.permissions.includes(p) : team.default_seller.includes(p));
    modal(`<h3>${u ? 'Editar ' + esc(u.name) : 'Novo vendedor'}</h3>
      <div class="fields">
        <div class="f w3"><label for="tu-n">Nome</label><input id="tu-n" value="${esc(u?.name || '')}"></div>
        <div class="f w3"><label for="tu-e">E-mail (login)</label><input id="tu-e" type="email" value="${esc(u?.email || '')}" ${u ? 'disabled' : ''}></div>
        <div class="f w3"><label for="tu-s">${u ? 'Nova senha (opcional)' : 'Senha inicial'}</label><input id="tu-s" type="text" autocomplete="off" placeholder="mínimo 8 caracteres"></div>
      </div>
      <h4>O que pode fazer</h4>
      <div class="checks">${perms.map(([k, l]) => `<label class="check" style="padding:8px 10px"><input type="checkbox" data-tp="${k}" ${has(k) ? 'checked' : ''}><div><b style="font-weight:500">${esc(l)}</b></div></label>`).join('')}</div>
      <div class="err" id="tu-err" hidden></div>
      <div class="modal-foot">${u ? `<button class="btn ghost ${u.active ? 'danger' : ''}" type="button" id="tu-act">${u.active ? 'Desativar acesso' : 'Reativar acesso'}</button>` : ''}<button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="tu-ok" type="button">Salvar</button></div>`, true);
    const perms_ = () => $$('[data-tp]').filter((c) => c.checked).map((c) => c.dataset.tp);
    $('#tu-ok').onclick = async () => {
      try {
        if (u) await api('PUT', `/api/team/${u.id}`, { name: $('#tu-n').value, permissions: perms_(), ...($('#tu-s').value ? { senha: $('#tu-s').value } : {}) });
        else await api('POST', '/api/team', { name: $('#tu-n').value, email: $('#tu-e').value, senha: $('#tu-s').value, permissions: perms_() });
        closeModal(); toast(u ? 'Vendedor atualizado' : 'Vendedor adicionado. Passe o e-mail e a senha para ele entrar.', 6000); X.render();
      } catch (e) { $('#tu-err').textContent = e.message; $('#tu-err').hidden = false; }
    };
    if ($('#tu-act')) $('#tu-act').onclick = async () => { await api('PUT', `/api/team/${u.id}`, { active: !u.active }); closeModal(); X.render(); };
  }

  /* ======================= Ficha rápida do veículo (v2.2) ======================= */
  async function vehiclePop(id) {
    let v = S.vehicles.find((x) => x.id === id);
    if (!v) { await X.loadVehicles(); v = S.vehicles.find((x) => x.id === id); }
    if (!v) return toast('Veículo não encontrado.');
    const fin = can('financeiro'); const f = v.financeiro || {};
    const lab = (key, list) => ((list || []).find((p) => p.key === key)?.label || '').split(' (')[0];
    const st = { rascunho: ['p-muted', 'Rascunho'], pronto: ['p-info', 'Pronto'], publicado: ['p-ok', 'No Marketplace'], vendido: ['p-muted', 'Vendido'] }[v.status] || ['p-muted', v.status];
    const kv = (k, val) => (val ? `<div class="kv2"><span>${k}</span><b>${val}</b></div>` : '');
    const vend = v.status === 'vendido';
    const sellers = vend ? await api('GET', '/api/team/sellers').catch(() => []) : [];
    modal(`<div class="vpop ${v.photos?.[0] ? '' : 'noimg'}">
        ${v.photos?.[0] ? `<img src="${esc(v.photos[0].url)}" alt="" class="vpop-img">` : ''}
        <div class="vpop-main">
          <h3>${esc(v.marca)} ${esc(v.modelo)} <span class="sub">${esc(v.versao || '')}</span></h3>
          <p><span class="pill ${st[0]}">${st[1]}</span>${v.parado ? ' <span class="pill p-warn">parado</span>' : ''}${v.placa ? ` <b class="mono">${esc(v.placa)}</b>` : ''}</p>
          <div class="kvs">
            ${kv('Ano', [v.ano_fab, v.ano_modelo].filter(Boolean).join('/'))}${kv('KM', v.km ? km(v.km) : '')}${kv('Cor', esc(v.cor || ''))}${kv('Câmbio', esc(v.cambio || ''))}
            ${kv('Preço', v.preco ? brl(v.preco) + (v.oferta_ativa ? ` · oferta ${brl(v.preco_oferta)}` : '') : '')}${kv('FIPE', v.fipe ? brl(v.fipe) : '')}
            ${kv('Repasse', v.preco_repasse ? brl(v.preco_repasse) : '')}${kv(vend ? 'Dias até vender' : 'Dias no estoque', String(v.dias_estoque))}
            ${kv('Propriedade', esc(lab(v.proprietario_tipo, S.me.options.propriedade)) + (TERC.includes(v.proprietario_tipo) && margemTxt(v) ? ` · margem ${margemTxt(v)}` : ''))}${kv('Documentação', esc(lab(v.doc_tipo, S.me.options.documentacao)))}
            ${!vend && v.local_status && v.local_status !== 'patio' ? kv('Onde está', esc(v.local_label) + (v.local_parceiro ? ': ' + esc(v.local_parceiro.nome) : '')) : ''}
            ${fin ? kv(f.base_label || 'Compra', f.previsto ? brl(f.previsto.base) : v.compra_valor ? brl(v.compra_valor) : '<span class="pill p-warn">informar</span>') : ''}
            ${fin ? kv('Custos', `${brl(f.custos_realizados ?? f.custos_total ?? 0)}${f.custos_previstos ? ` + ${brl(f.custos_previstos)} previstos` : ''}`) : ''}
            ${fin && !vend && f.previsto ? kv('Lucro previsto', `<span class="${f.previsto.liquido < 0 ? 'neg' : ''}">${brl(f.previsto.liquido)} · ${pct(f.previsto.margem_pct)}%</span>`) : ''}
            ${vend ? kv('Vendido em', fmtDate(v.vendido_em)) + kv('Valor da venda', v.venda_valor ? brl(v.venda_valor) : '') + kv('Comprador', esc(v.venda_comprador || '')) + kv('Vendedor', esc(sellers.find((x) => x.id === v.venda_vendedor_id)?.name || '')) + kv('Pagamento', esc(v.venda_pagamento || '')) + (v.venda_troca_valor ? kv('Na troca', `${brl(v.venda_troca_valor)}${v.venda_troca_id ? ` · <button class="vlink" type="button" data-vp="${v.venda_troca_id}">${esc(v.venda_troca_desc || 'ver carro')}</button>` : ''}`) : '') + (v.venda_financiado ? kv('Financiado', `${brl(v.venda_financiado)}${v.venda_financeira ? ' · ' + esc(v.venda_financeira) : ''}${v.venda_fin_parcelas ? ` · ${v.venda_fin_parcelas}x ${brl(v.venda_fin_parcela)}` : ''}`) : '') + (v.venda_boleto_qtd ? kv('Boletos', `${v.venda_boleto_qtd}x ${brl(v.venda_boleto_valor)}`) : '') + kv('Documento', esc(v.doc_status_label || '')) : ''}
            ${fin && vend && f.real ? kv('Lucro da venda', `<span class="${f.real.liquido < 0 ? 'neg' : ''}">${brl(f.real.liquido)} · ${pct(f.real.margem_pct)}%</span>`) : ''}
          </div>
        </div>
      </div>
      <div class="modal-foot">${fin ? '<button class="btn" type="button" id="vp-fin">Custos e margem</button>' : ''}${podeContrato() ? '<button class="btn" type="button" id="vp-ct">📄 Contrato</button>' : ''}<button class="btn" data-close type="button">Fechar</button>${can('cadastrar') || can('vender') ? '<button class="btn primary" type="button" id="vp-ed">Editar</button>' : ''}</div>`, true);
    if ($('#vp-ct')) $('#vp-ct').onclick = () => X.contratoDoCarro(id);
    if ($('#vp-ed')) $('#vp-ed').onclick = () => { if (vend && !can('cadastrar')) return saleEditModal(id); closeModal(); location.hash = 'editar-' + id; };
    if ($('#vp-fin')) $('#vp-fin').onclick = () => financeModal(id);
  }
  // Republicação: tirar da lista "Não concluídas" (deu certo ou dispensar).
  document.addEventListener('click', async (e) => {
    const j = e.target.closest('[data-jres]'); if (!j) return;
    j.disabled = true;
    try { await api('POST', `/api/jobs/${j.dataset.jres}/resolve`, { deu_certo: !!j.dataset.ok }); await X.loadVehicles(); X.S.jobs = await api('GET', '/api/jobs'); X.render(); toast(j.dataset.ok ? 'Marcado como publicado' : 'Aviso dispensado'); }
    catch (err) { toast(err.message); j.disabled = false; }
  });
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-vp]');
    if (b) { e.preventDefault(); vehiclePop(Number(b.dataset.vp)); }
  });

  /* ======================= Grupos de repasse (v2.2) ======================= */
  /* ======================= Do GiroAuto Repasse para o estoque (v2.18) ======================= */
  X.doRepasseModal = async (grupo = 'todos') => {
    modal('<h3>Trazer do GiroAuto Repasse</h3><div class="loading">Buscando anúncios no Repasse…</div>', true);
    let L;
    try { L = await api('GET', `/api/repasse/anuncios?grupo=${grupo}`); }
    catch (e) {
      return modal(`<h3>Trazer do GiroAuto Repasse</h3><div class="warnbox">${esc(e.message)}</div>
        <div class="modal-foot"><a class="btn primary" href="/repasse/" target="_blank" rel="noopener">Abrir o Repasse</a><button class="btn" type="button" id="dr-again">Tentar de novo</button><button class="btn" data-close type="button">Fechar</button></div>`, true),
        ($('#dr-again').onclick = () => X.doRepasseModal(grupo));
    }
    const chip = (k, l) => `<button class="chip" type="button" data-drg="${k}" aria-pressed="${grupo === k}">${l}</button>`;
    modal(`<h3>Trazer do GiroAuto Repasse</h3>
      <p class="note">O carro entra no estoque com as fotos, os dados, a FIPE e o <b>valor de compra = preço de repasse</b>. Depois é só completar o preço de venda e publicar.</p>
      <div class="chips">${chip('todos', 'Todos')}${chip('fila', 'Fila')}${chip('circulacao', 'Em circulação')}</div>
      <div class="stack" style="gap:8px;margin-top:10px;max-height:60vh;overflow:auto">${L.length ? L.map((a) => `
        <div class="rgrow" style="grid-template-columns:72px 1fr auto;align-items:center">
          ${a.capa ? `<img src="${esc(a.capa)}" alt="" loading="lazy" style="width:72px;height:54px;object-fit:cover;border-radius:6px">` : '<span class="sub">sem foto</span>'}
          <span><b>${esc(a.titulo || 'Sem título')}</b><br><span class="sub">${esc(a.codigo || '')} · ${esc(a.situacao)} · ${a.n_fotos} foto(s)${a.veiculo?.preco ? ' · repasse ' + brl(a.veiculo.preco) : ''}</span></span>
          ${a.no_estoque ? `<a class="btn sm" href="#editar-${a.no_estoque}" data-close>${a.da_loja ? 'Da sua loja' : 'Já no estoque'}</a>` : `<button class="btn sm primary" type="button" data-drimp="${esc(a.id)}">Trazer para o estoque</button>`}
        </div>`).join('') : '<div class="sub">Nenhum anúncio na Fila ou em circulação.</div>'}</div>
      <div class="err" id="dr-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button></div>`, true);
    $$('[data-drg]').forEach((b) => { b.onclick = () => X.doRepasseModal(b.dataset.drg); });
    $$('[data-drimp]').forEach((b) => {
      b.onclick = async () => {
        b.disabled = true; b.textContent = 'Trazendo fotos…';
        try {
          const r = await api('POST', '/api/repasse/importar', { id: b.dataset.drimp });
          toast(r.jaExistia ? 'Este carro já estava no estoque.' : `Carro trazido para o estoque com ${r.fotos} foto(s).${r.aviso ? ' ' + r.aviso : ''} Complete o preço de venda.`, 6000);
          closeModal();
          location.hash = 'editar-' + r.id;
        } catch (e) { b.disabled = false; b.textContent = 'Trazer para o estoque'; $('#dr-err').textContent = e.message; $('#dr-err').hidden = false; }
      };
    });
  };

  X.repasseModal = async (v, back) => {
    let R;
    try { R = await api('GET', `/api/vehicles/${v.id}/repasse`); } catch (e) { return toast(e.message, 6000); }
    const ultimo = (nome) => R.posts.find((p) => p.grupo === nome);
    const tabs = [['instagram', 'Instagram'], ['webmotors', 'Webmotors'], ['olx', 'OLX'], ['repasse', 'Grupo de repasse']];
    // wa.me quebra os emojis no WhatsApp Web; por isso abre direto o app (celular) ou o WhatsApp Web (computador).
    const waUrl = (t) => (isMobile() ? `whatsapp://send?text=${encodeURIComponent(t)}` : `https://web.whatsapp.com/send?text=${encodeURIComponent(t)}`);
    modal(`<h3>Divulgar ${esc(v.marca)} ${esc(v.modelo)}</h3>
      <div class="chips" role="tablist">${tabs.map(([k, l]) => `<button class="chip" type="button" role="tab" data-rtab="${k}" aria-pressed="${k === 'repasse'}">${l}</button>`).join('')}</div>
      <p class="note">Para grupos de lojistas no WhatsApp, Facebook ou Telegram. Esses apps não deixam sistemas postarem sozinhos em grupos, então o GiroAuto deixa o texto e as fotos prontos e registra em quais grupos o carro já foi enviado.</p>
      <div class="fields">
        <div class="f"><label for="rp-p">Preço de repasse (R$)</label><input id="rp-p" inputmode="numeric" value="${R.preco_repasse || ''}" placeholder="${R.preco ? brl(R.preco) : ''}" ${can('precos') ? '' : 'disabled'}><span class="hint">Anúncio ${brl(R.preco)}${R.fipe ? ` · FIPE ${brl(R.fipe)}` : ''}. Não aparece nos anúncios.</span></div>
        <div class="f w3"><label for="rp-d">Detalhes (opcional)</label><input id="rp-d" maxlength="300" value="${esc(R.detalhes || '')}" placeholder="Ex.: pequeno amassado na porta traseira, 2 chaves"></div>
        <div class="f" style="align-self:center"><button class="btn" type="button" id="rp-ps">Salvar e atualizar texto</button></div>
      </div>
      ${S.me.user.is_admin && can('publicar') ? `<div class="infobox" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:220px"><b>GiroAuto Repasse</b>: manda este carro, com fotos e o preço de repasse, para a <b>Fila</b> do Repasse. Lá você confere e aprova, e ele vai para o grupo.${R.posts.find((p) => p.grupo === 'GiroAuto Repasse (Fila)') ? ` <span class="pill p-ok">enviado ${fmtDate(R.posts.find((p) => p.grupo === 'GiroAuto Repasse (Fila)').created_at)}</span>` : ''}</span><button class="btn primary" type="button" id="rp-fila">Enviar para a Fila do Repasse</button></div>` : ''}
      <div class="f"><label for="rp-t">Texto para o grupo</label><textarea id="rp-t" rows="9">${esc(R.texto)}</textarea></div>
      <div class="btnrow">
        <button class="btn primary" type="button" id="rp-share">Enviar texto e fotos</button>
        <button class="btn" type="button" id="rp-one">WhatsApp (1 foto)</button>
        <a class="btn" id="rp-wa" href="${esc(waUrl(R.texto))}" target="_blank" rel="noopener">WhatsApp (só texto)</a>
        <button class="btn" type="button" id="rp-cp">Copiar texto</button>
        <a class="btn" href="/api/vehicles/${v.id}/photos.zip">Baixar fotos (.zip)</a>
      </div>
      <p class="note">"Enviar texto e fotos" e "WhatsApp (1 foto)" abrem o compartilhamento do aparelho: escolha o WhatsApp e o grupo (no celular e no Chrome do Windows). Onde o compartilhamento não existir, o texto abre no WhatsApp e a foto da capa fica copiada: cole com Ctrl+V na conversa.</p>
      <h4>Grupos da loja</h4>
      <div class="rglist">${R.grupos.length ? R.grupos.map((g) => { const u = ultimo(g.nome); return `<div class="rgrow"><label class="rgl"><input type="checkbox" data-rg="${esc(g.nome)}"><span><b>${esc(g.nome)}</b> <span class="sub">${esc(R.tipos[g.tipo] || g.tipo)}</span></span></label><span>${u ? `<span class="pill p-ok">enviado ${fmtDate(u.created_at)}</span>` : '<span class="sub">ainda não enviado</span>'}</span>${g.link ? `<a class="btn sm" href="${esc(g.link)}" target="_blank" rel="noopener">Abrir grupo</a>` : '<span></span>'}</div>`; }).join('') : '<div class="rgrow"><span class="sub">Nenhum grupo cadastrado. Cadastre abaixo os grupos de repasse da loja (nome e link de convite).</span></div>'}</div>
      ${R.grupos.length && can('publicar') ? '<div class="btnrow" style="margin-top:8px"><button class="btn" type="button" id="rp-mark">Marcar selecionados como enviados</button></div>' : ''}
      <details ${R.grupos.length ? '' : 'open'} style="margin-top:10px"><summary style="cursor:pointer;font-weight:600">Cadastrar e editar grupos</summary>
        <div id="rp-gl" class="stack" style="gap:6px;margin-top:8px">${[...R.grupos, {}].map((g, i) => groupRow(g, i, R.tipos)).join('')}</div>
        <div class="btnrow" style="margin-top:8px"><button class="btn sm" type="button" id="rp-ga">+ Outro grupo</button><button class="btn sm primary" type="button" id="rp-gs">Salvar grupos</button></div>
      </details>
      ${R.posts.length ? `<h4>Histórico</h4><div class="timeline">${R.posts.slice(0, 20).map((p) => `<div><b>${esc(p.grupo)}</b> <span class="sub">${fmtDate(p.created_at)}${p.user_name ? ' · ' + esc(p.user_name) : ''}</span></div>`).join('')}</div>` : ''}
      <div class="err" id="rp-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button></div>`, true);
    const err = (m) => { $('#rp-err').textContent = m; $('#rp-err').hidden = false; };
    $$('[data-rtab]').forEach((b) => { b.onclick = () => { if (b.dataset.rtab !== 'repasse') back(b.dataset.rtab); }; });
    $('#rp-t').oninput = () => { $('#rp-wa').href = waUrl($('#rp-t').value); };
    $('#rp-cp').onclick = (e) => X.copyText($('#rp-t').value, e.target);
    if ($('#rp-fila')) $('#rp-fila').onclick = async () => {
      const b = $('#rp-fila'); b.disabled = true; b.textContent = 'Enviando fotos…';
      try {
        const r = await api('POST', `/api/vehicles/${v.id}/repasse/fila`, {});
        toast(r.jaExistia ? `Este carro já está no Repasse (${r.codigo || r.status}).` : `Enviado para a Fila do Repasse com ${r.fotos} foto(s). Aprove lá para ir ao grupo.`, 7000);
        X.repasseModal(v, back);
      } catch (e) {
        b.disabled = false; b.textContent = 'Enviar para a Fila do Repasse';
        err(e.message + (/Entre no GiroAuto Repasse/.test(e.message) ? ' ' : ''));
        if (/Entre no GiroAuto Repasse/.test(e.message)) $('#rp-err').insertAdjacentHTML('beforeend', ' <a class="link" href="/repasse/" target="_blank" rel="noopener">Abrir o Repasse</a>');
      }
    };
    $('#rp-ps').onclick = async () => {
      const body = { detalhes: $('#rp-d').value };
      if (can('precos')) body.preco_repasse = $('#rp-p').value;
      try { await api('PUT', `/api/vehicles/${v.id}/repasse-preco`, body); toast('Salvo. Texto atualizado.'); X.repasseModal(v, back); } catch (e) { err(e.message); }
    };
    const fotoFile = async (u, i) => { const bl = await (await fetch(u)).blob(); return new File([bl], `foto-${i + 1}.jpg`, { type: bl.type || 'image/jpeg' }); };
    // Copia a foto (PNG) para colar com Ctrl+V no WhatsApp Web.
    const copiarFoto = async (u) => {
      try {
        const img = await createImageBitmap(await (await fetch(u)).blob());
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; c.getContext('2d').drawImage(img, 0, 0);
        const png = await new Promise((r) => c.toBlob(r, 'image/png'));
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
        return true;
      } catch { return false; }
    };
    const enviar = async (n, btn) => {
      const text = $('#rp-t').value;
      const fotos = R.fotos.slice(0, n);
      try {
        if (navigator.share && fotos.length) {
          btn.disabled = true;
          const files = await Promise.all(fotos.map(fotoFile));
          btn.disabled = false;
          if (navigator.canShare?.({ files, text })) { await navigator.share({ files, text }); return; }
        }
      } catch (e) { btn.disabled = false; if (e.name === 'AbortError') return; }
      const ok = fotos.length ? await copiarFoto(fotos[0]) : false;
      window.open(waUrl(text), '_blank', 'noopener');
      toast(ok ? 'Texto aberto no WhatsApp e foto da capa copiada: escolha o grupo e cole a foto (Ctrl+V).' : 'Texto aberto no WhatsApp: escolha o grupo e anexe as fotos baixadas.', 8000);
    };
    $('#rp-share').onclick = () => enviar(8, $('#rp-share'));
    $('#rp-one').onclick = () => enviar(1, $('#rp-one'));
    if ($('#rp-mark')) $('#rp-mark').onclick = async () => {
      const grupos = $$('[data-rg]').filter((c) => c.checked).map((c) => c.dataset.rg);
      if (!grupos.length) return err('Marque os grupos em que você enviou o carro.');
      try { await api('POST', `/api/vehicles/${v.id}/repasse`, { grupos }); toast('Envio registrado'); X.repasseModal(v, back); } catch (e) { err(e.message); }
    };
    $('#rp-ga').onclick = () => { const n = $$('#rp-gl .grow').length; $('#rp-gl').insertAdjacentHTML('beforeend', groupRow({}, n, R.tipos)); };
    $('#rp-gs').onclick = async () => {
      const grupos = $$('#rp-gl .grow').map((r) => ({ id: r.dataset.id, nome: r.querySelector('[data-gn]').value, tipo: r.querySelector('[data-gt2]').value, link: r.querySelector('[data-gk]').value })).filter((g) => g.nome.trim());
      try { await api('PUT', '/api/store/repasse-grupos', { grupos }); toast('Grupos salvos'); X.repasseModal(v, back); } catch (e) { err(e.message); }
    };
  };
  function groupRow(g, i, tipos) {
    return `<div class="grow fields" data-id="${esc(g.id || '')}">
      <div class="f w3"><label for="gn-${i}">Nome do grupo</label><input id="gn-${i}" data-gn value="${esc(g.nome || '')}" placeholder="Repasse PR Oeste"></div>
      <div class="f"><label for="gt-${i}">App</label><select id="gt-${i}" data-gt2>${opt(Object.entries(tipos), g.tipo || 'whatsapp')}</select></div>
      <div class="f w3"><label for="gk-${i}">Link do grupo (opcional)</label><input id="gk-${i}" data-gk value="${esc(g.link || '')}" placeholder="https://chat.whatsapp.com/…"></div>
    </div>`;
  }

  /* ======================= Tela: Equipe (v2.2) ======================= */
  const PERM_CURTO = { cadastrar: 'Cadastrar', precos: 'Preços', excluir: 'Excluir', publicar: 'Publicar', vender: 'Vender', campanhas: 'Campanhas', financeiro: 'Financeiro', gestao: 'Resultados', parceiros: 'Parceiros', config: 'Config.' };
  X.views.equipe = {
    async html() {
      if (!owner()) return '<div class="err">Só o administrador da loja gerencia a equipe.</div>';
      const team = await api('GET', '/api/team');
      X._team = team;
      const keys = Object.keys(team.perms);
      return `<div class="head"><div><h1>Equipe</h1><p>Cadastre os vendedores e escolha o que cada um pode fazer. Cada um entra com o próprio e-mail e senha.</p></div><button class="btn primary" type="button" id="tuNew">+ Adicionar vendedor</button></div>
        <div class="table-wrap"><table class="tbl team"><thead><tr><th>Pessoa</th><th>Situação</th>${keys.map((k) => `<th class="c" title="${esc(team.perms[k])}">${PERM_CURTO[k] || k}</th>`).join('')}<th></th></tr></thead><tbody>
        ${team.users.map((u) => `<tr><td><b>${esc(u.name)}</b><br><span class="sub">${esc(u.email)}</span></td>
          <td>${u.role === 'admin' ? '<span class="pill p-ok">Administrador</span>' : u.active ? '<span class="pill p-info">Ativo</span>' : '<span class="pill p-bad">Sem acesso</span>'}</td>
          ${keys.map((k) => `<td class="c">${u.permissions.includes(k) ? '<span class="yes" aria-label="sim">✓</span>' : '<span class="no" aria-label="não">·</span>'}</td>`).join('')}
          <td>${u.role === 'admin' ? '' : `<button class="btn sm" type="button" data-tu="${u.id}">Editar</button>`}</td></tr>`).join('')}</tbody></table></div>
        <div class="grid2 eq" style="margin-top:14px">
          <div class="panel"><h2>Como o vendedor entra</h2><ol class="steps-list">
            <li>Clique em <b>+ Adicionar vendedor</b>, informe nome, e-mail e uma senha inicial e marque as permissões.</li>
            <li>Passe para ele o endereço <b>${esc(location.origin)}</b>, o e-mail e a senha.</li>
            <li>Ele entra e troca a senha em <b>Configurações &gt; Minha senha</b>. Só vê e faz o que você liberou.</li>
            <li>Para tirar o acesso, clique em <b>Editar &gt; Desativar acesso</b>: ele sai na hora.</li></ol></div>
          <div class="panel"><h2>O que cada permissão libera</h2><div class="cfields">${keys.map((k) => `<div class="cf"><span class="k"><b>${PERM_CURTO[k] || k}</b></span><span class="v" style="font-weight:400">${esc(team.perms[k])}</span><span></span></div>`).join('')}</div>
            <p class="note">Sem "Financeiro", o vendedor não vê valores de compra, custos e margem.</p></div>
        </div>`;
    },
    bind() {
      if (!X._team) return;
      $('#tuNew') && ($('#tuNew').onclick = () => userModal(null, X._team));
      $$('[data-tu]').forEach((b) => { b.onclick = () => userModal(X._team.users.find((u) => u.id === Number(b.dataset.tu)), X._team); });
    },
  };

  /* ======================= Contatos (v2.4) ======================= */
  const CT = { busca: '', papel: '', filtro: '', sel: new Set(), data: null };
  const MODELOS_MSG = [
    ['feirao', 'Feirão', 'Oi {nome}! Aqui é da {loja}. Neste sábado tem feirão com condições especiais em todo o estoque. Venha conferir ou responda esta mensagem que eu te mando as opções.'],
    ['resgate', 'Resgatar cliente', 'Oi {nome}, tudo bem? Aqui é da {loja}. Faz um tempo que você comprou com a gente. Está pensando em trocar de carro? Temos novidades no estoque e avaliamos o seu na troca.'],
    ['posvenda', 'Pós-venda', 'Oi {nome}! Aqui é da {loja}. Passando para saber como está o carro e se precisa de alguma coisa. Conte com a gente!'],
    ['novidade', 'Novidade no estoque', 'Oi {nome}! Acabou de chegar na {loja} um carro que pode te interessar. Quer que eu te mande as fotos?'],
    ['dica', 'Dica / conteúdo', 'Oi {nome}! Dica da {loja}: antes de pegar a estrada, confira a calibragem dos pneus e o nível do óleo. Precisando, estamos à disposição.'],
    ['consig', 'Atualizar consignatário', 'Oi {nome}, aqui é da {loja}. Passando para te atualizar sobre o seu carro aqui na loja.'],
  ];
  const diasDesde = (d) => (d ? Math.floor((Date.now() - Date.parse(String(d).length <= 10 ? d + 'T12:00:00' : String(d).replace(' ', 'T') + 'Z')) / 864e5) : null);
  function ctFiltrados() {
    const q = CT.busca.toLowerCase().replace(/\D/g, '') ? CT.busca.replace(/\D/g, '') : CT.busca.toLowerCase();
    return (CT.data?.contatos || []).filter((c) => {
      if (CT.papel && !c.papeis.includes(CT.papel)) return false;
      if (q && !(String(c.nome || '').toLowerCase().includes(q) || c.telefone.includes(q))) return false;
      if (CT.filtro === 'compraram6m') return c.ultima_compra && diasDesde(c.ultima_compra) >= 180;
      if (CT.filtro === 'semcontato90') return !c.ultimo_contato || diasDesde(c.ultimo_contato) >= 90;
      if (CT.filtro === 'posvenda') return c.ultima_compra && diasDesde(c.ultima_compra) <= 30;
      if (CT.filtro === 'optout') return c.opt_out;
      return true;
    });
  }
  function ctTabela() {
    const L = ctFiltrados();
    return `<div class="table-wrap"><table class="tbl compact"><thead><tr><th style="width:28px"><input type="checkbox" id="ct-all" aria-label="Selecionar todos" ${L.length && L.every((c) => CT.sel.has(c.id)) ? 'checked' : ''}></th><th>Contato</th><th>Papel</th><th>Carros</th><th>Último contato</th><th></th></tr></thead><tbody>
      ${L.map((c) => `<tr class="${c.opt_out ? 'muted' : ''}"><td><input type="checkbox" data-cs="${c.id}" ${CT.sel.has(c.id) ? 'checked' : ''} ${c.opt_out ? 'disabled title="Pediu para não receber mensagens"' : ''} aria-label="Selecionar ${esc(c.nome || c.telefone)}"></td>
        <td><button class="vlink" type="button" data-ct="${c.id}">${esc(c.nome || 'Sem nome')}</button><br><span class="sub">${esc(c.telefone.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3'))}${c.cidade ? ' · ' + esc(c.cidade) : ''}</span></td>
        <td>${c.papeis_label.map((p) => `<span class="pill p-info">${esc(p)}</span>`).join(' ') || '<span class="sub">—</span>'}${c.opt_out ? ' <span class="pill p-bad">não quer receber</span>' : ''}</td>
        <td>${c.veiculos.map((v) => `<button class="vlink sub" type="button" data-vp="${v.id}">${esc(v.titulo)}</button>`).join('<br>') || '<span class="sub">—</span>'}</td>
        <td>${c.ultimo_contato ? `${fmtDate(c.ultimo_contato)}<br><span class="sub">há ${diasDesde(c.ultimo_contato)} dias</span>` : '<span class="sub">—</span>'}</td>
        <td><a class="btn sm" href="${esc(waLink(c.telefone))}" target="_blank" rel="noopener">WhatsApp</a></td></tr>`).join('') || '<tr><td colspan="6" class="sub">Nenhum contato com esses filtros.</td></tr>'}</tbody></table></div>
      <p class="note">${L.length} contato(s) na lista · ${CT.sel.size} selecionado(s).</p>`;
  }
  async function contatosHtml() {
    const [D, W] = await Promise.all([api('GET', '/api/contacts'), api('GET', '/api/wa/campaigns').catch(() => [])]);
    CT.data = D; CT.campanhas = W;
    const cont = (k) => D.contatos.filter((c) => c.papeis.includes(k)).length;
    return `<div class="toolbar ct-bar">
        <input id="ct-q" type="search" placeholder="Buscar nome ou telefone" value="${esc(CT.busca)}" style="min-width:200px">
        <div class="chips">${[['', `Todos (${D.contatos.length})`], ...Object.entries(D.papeis).filter(([k]) => cont(k)).map(([k, l]) => [k, `${l} (${cont(k)})`])].map(([k, l]) => `<button class="chip" type="button" data-cp="${k}" aria-pressed="${CT.papel === k}">${l}</button>`).join('')}</div>
        <select id="ct-f" aria-label="Filtro"><option value="">Todos</option><option value="posvenda" ${CT.filtro === 'posvenda' ? 'selected' : ''}>Compraram nos últimos 30 dias (pós-venda)</option><option value="compraram6m" ${CT.filtro === 'compraram6m' ? 'selected' : ''}>Compraram há 6+ meses (resgatar)</option><option value="semcontato90" ${CT.filtro === 'semcontato90' ? 'selected' : ''}>Sem contato há 90+ dias</option><option value="optout" ${CT.filtro === 'optout' ? 'selected' : ''}>Não querem receber</option></select>
        <span class="grow1"></span>
        <button class="btn ghost danger" type="button" id="ct-del" ${CT.sel.size ? '' : 'hidden'}>Excluir (<span id="ct-nd">${CT.sel.size}</span>)</button>
        <button class="btn" type="button" id="ct-new">+ Contato</button>
        <button class="btn primary" type="button" id="ct-send">Enviar mensagem (<span id="ct-n">${CT.sel.size}</span>)</button>
      </div>
      <div id="ct-tab">${ctTabela()}</div>
      <div class="panel" style="margin-top:12px"><h2>Mensagens enviadas</h2>
        ${W.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>Mensagem</th><th>Modo</th><th>Data</th><th class="r">Enviadas</th><th></th></tr></thead><tbody>${W.map((w) => `<tr><td><b>${esc(w.nome)}</b><br><span class="sub">${esc(w.mensagem.slice(0, 80))}${w.mensagem.length > 80 ? '…' : ''}</span></td><td>${w.modo === 'api' ? 'Automático (API)' : 'Assistido'}</td><td>${fmtDate(w.created_at)}<br><span class="sub">${esc(w.user_name || '')}</span></td><td class="r">${w.ok}/${w.total}${w.erro ? ` <span class="pill p-bad">${w.erro} falha(s)</span>` : ''}</td><td>${w.modo !== 'api' && w.status !== 'concluida' ? `<button class="btn sm primary" type="button" data-wq="${w.id}">Continuar</button>` : `<button class="btn sm" type="button" data-wq="${w.id}">Ver</button>`}</td></tr>`).join('')}</tbody></table></div>` : '<p class="sub">Selecione contatos acima e clique em Enviar mensagem: feirão, resgate de clientes antigos, pós-venda, novidades e dicas.</p>'}
      </div>`;
  }
  function contatosBind() {
    const selUi = () => { $('#ct-n').textContent = CT.sel.size; $('#ct-nd').textContent = CT.sel.size; $('#ct-del').hidden = !CT.sel.size; };
    const refresh = () => { $('#ct-tab').innerHTML = ctTabela(); selUi(); bindTab(); };
    const bindTab = () => {
      $$('[data-cs]').forEach((c) => { c.onchange = () => { if (c.checked) CT.sel.add(Number(c.dataset.cs)); else CT.sel.delete(Number(c.dataset.cs)); selUi(); }; });
      $('#ct-all') && ($('#ct-all').onchange = () => { ctFiltrados().filter((c) => !c.opt_out).forEach((c) => { if ($('#ct-all').checked) CT.sel.add(c.id); else CT.sel.delete(c.id); }); refresh(); });
      $$('[data-ct]').forEach((b) => { b.onclick = () => contactModal(Number(b.dataset.ct)); });
    };
    bindTab();
    $('#ct-q').oninput = () => { CT.busca = $('#ct-q').value; refresh(); };
    $('#ct-f').onchange = () => { CT.filtro = $('#ct-f').value; refresh(); };
    $$('[data-cp]').forEach((b) => { b.onclick = () => { CT.papel = b.dataset.cp; $$('[data-cp]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); refresh(); }; });
    $('#ct-new').onclick = () => contactForm();
    $('#ct-del').onclick = () => { const ids = [...CT.sel]; if (ids.length) ctExcluir(ids); };
    $('#ct-send').onclick = () => (CT.sel.size ? composeModal([...CT.sel]) : toast('Selecione os contatos na lista (caixinha à esquerda).'));
    $$('[data-wq]').forEach((b) => { b.onclick = () => queueModal(Number(b.dataset.wq)); });
  }
  function contactForm(c = {}) {
    const P = CT.data?.papeis || {};
    modal(`<h3>${c.id ? 'Editar contato' : 'Novo contato'}</h3>
      <div class="fields">
        <div class="f w3"><label for="cf-n">Nome</label><input id="cf-n" value="${esc(c.nome || '')}"></div>
        <div class="f"><label for="cf-t">WhatsApp</label><input id="cf-t" inputmode="tel" value="${esc(c.telefone || '')}" placeholder="(44) 99999-0000"></div>
        <div class="f"><label for="cf-c">Cidade</label><input id="cf-c" value="${esc(c.cidade || '')}"></div>
        <div class="f w3"><label for="cf-e">E-mail</label><input id="cf-e" type="email" value="${esc(c.email || '')}"></div>
        <div class="f w3"><label for="cf-o">Observações</label><input id="cf-o" value="${esc(c.obs || '')}" placeholder="Interesse, carro que procura…"></div>
      </div>
      <h4>Papel (pode ter mais de um)</h4>
      <div class="chips">${Object.entries(P).map(([k, l]) => `<label class="chip"><input type="checkbox" data-pp="${k}" ${(c.papeis || []).includes(k) ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
      <label class="check" style="margin-top:10px"><input type="checkbox" id="cf-x" ${c.opt_out ? 'checked' : ''}><div><b>Não quer receber mensagens</b><span>Fica de fora dos envios em massa.</span></div></label>
      <div class="err" id="cf-err" hidden></div>
      <div class="modal-foot">${c.id ? '<button class="btn ghost danger" type="button" id="cf-del" style="margin-right:auto">Excluir</button>' : ''}<button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="cf-ok" type="button">Salvar</button></div>`);
    if ($('#cf-del')) $('#cf-del').onclick = () => ctExcluir([c.id], c.nome);
    $('#cf-ok').onclick = async () => {
      const body = { nome: $('#cf-n').value, telefone: $('#cf-t').value, cidade: $('#cf-c').value, email: $('#cf-e').value, obs: $('#cf-o').value, opt_out: $('#cf-x').checked, papeis: $$('[data-pp]').filter((x) => x.checked).map((x) => x.dataset.pp) };
      try { await api(c.id ? 'PUT' : 'POST', c.id ? `/api/contacts/${c.id}` : '/api/contacts', body); closeModal(); toast('Contato salvo'); X.render(); }
      catch (e) { $('#cf-err').textContent = e.message; $('#cf-err').hidden = false; }
    };
  }
  // Exclui um ou vários contatos, com confirmação (v2.13).
  function ctExcluir(ids, nome) {
    const um = ids.length === 1;
    confirmBox(um ? 'Excluir contato?' : `Excluir ${ids.length} contatos?`,
      `${um ? `<b>${esc(nome || 'Este contato')}</b> sai` : 'Eles saem'} da lista de contatos e dos envios de mensagem, e as anotações do histórico são apagadas. Carros, vendas e leads ligados continuam como estão. Se a pessoa voltar como lead, o contato reaparece.`,
      'Excluir', async () => {
        const r = await api('POST', '/api/contacts/excluir', { ids });
        ids.forEach((i) => CT.sel.delete(i));
        toast(r.excluidos === 1 ? 'Contato excluído' : `${r.excluidos} contatos excluídos`); X.render();
      }, true);
  }
  async function contactModal(id) {
    let D; try { D = await api('GET', `/api/contacts/${id}`); } catch (e) { return toast(e.message); }
    const c = D.contato;
    modal(`<h3>${esc(c.nome || 'Sem nome')} <span class="sub">${c.papeis_label.map(esc).join(' · ')}</span></h3>
      <p><b>${esc(c.telefone.replace(/^(\d{2})(\d{4,5})(\d{4})$/, '($1) $2-$3'))}</b>${c.cidade ? ' · ' + esc(c.cidade) : ''}${c.email ? ' · ' + esc(c.email) : ''}${c.opt_out ? ' <span class="pill p-bad">não quer receber mensagens</span>' : ''}${c.obs ? `<br><span class="sub">${esc(c.obs)}</span>` : ''}</p>
      <div class="btnrow"><a class="btn primary" href="${esc(waLink(c.telefone))}" target="_blank" rel="noopener">Abrir WhatsApp</a><button class="btn" type="button" id="cm-ed">Editar</button><button class="btn" type="button" id="cm-msg">Mensagem pronta</button></div>
      <h4>Registrar contato</h4>
      <div class="fields"><div class="f"><label for="cm-t">Tipo</label><select id="cm-t">${opt(Object.entries(CT.data?.tipos_nota || { nota: 'Anotação' }).filter(([k]) => k !== 'campanha'), 'nota')}</select></div><div class="f w3"><label for="cm-x">O que foi conversado</label><input id="cm-x" placeholder="Ex.: quer um SUV até 90 mil, ligar em março"></div><div class="f" style="align-self:end"><button class="btn" type="button" id="cm-add">Registrar</button></div></div>
      <h4>Histórico</h4>
      <div class="timeline">${D.historico.length ? D.historico.map((e) => `<div>${e.icone} <b>${esc(e.texto)}</b> <span class="sub">${fmtDate(e.data)}${e.user ? ' · ' + esc(e.user) : ''}</span>${e.vehicle_id ? ` <button class="vlink sub" type="button" data-vp="${e.vehicle_id}">ver carro</button>` : ''}</div>`).join('') : '<p class="sub">Sem histórico ainda.</p>'}</div>
      <div class="modal-foot"><button class="btn ghost danger" type="button" id="cm-del" style="margin-right:auto">Excluir contato</button><button class="btn" data-close type="button">Fechar</button></div>`, true);
    $('#cm-del').onclick = () => ctExcluir([c.id], c.nome);
    $('#cm-ed').onclick = () => contactForm(c);
    $('#cm-msg').onclick = () => composeModal([c.id]);
    $('#cm-add').onclick = async () => {
      try { await api('POST', `/api/contacts/${c.id}/notes`, { tipo: $('#cm-t').value, texto: $('#cm-x').value }); contactModal(id); } catch (e) { toast(e.message); }
    };
  }
  function composeModal(ids) {
    const cloud = CT.data?.cloud || {};
    const primeiro = (CT.data?.contatos || []).find((c) => c.id === ids[0]);
    modal(`<h3>Mensagem para ${ids.length} contato(s)</h3>
      <div class="chips">${MODELOS_MSG.map(([k, l]) => `<button class="chip" type="button" data-mm="${k}">${l}</button>`).join('')}</div>
      <div class="fields">
        <div class="f w6"><label for="cp-n">Nome do envio</label><input id="cp-n" placeholder="Ex.: Feirão de outubro"></div>
        <div class="f w6"><label for="cp-m">Mensagem</label><textarea id="cp-m" rows="5" placeholder="Use {nome} para o primeiro nome do contato e {loja} para o nome da loja."></textarea><span class="hint">Prévia para ${esc(primeiro?.nome || 'o primeiro contato')}: <i id="cp-pv"></i></span></div>
      </div>
      <h4>Como enviar</h4>
      <label class="check"><input type="radio" name="cp-modo" value="assistido" checked><div><b>Pelo meu WhatsApp (assistido)</b><span>Gratuito. O GiroAuto abre cada conversa com a mensagem pronta e você só aperta Enviar. Seguro para o seu número.</span></div></label>
      <label class="check" style="margin-top:6px"><input type="radio" name="cp-modo" value="api" ${cloud.configurado ? '' : 'disabled'}><div><b>Automático pela API oficial do WhatsApp</b><span>${cloud.configurado ? `Envia sozinho para todos usando o modelo aprovado "${esc(cloud.template)}". A Meta cobra por conversa iniciada.` : 'Não configurado. O administrador ativa em Configurações &gt; WhatsApp automático.'}</span></div></label>
      <p class="note">Mande só para quem é cliente ou já falou com a loja e respeite quem pedir para parar: disparos para desconhecidos podem bloquear o número.</p>
      <div class="err" id="cp-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="cp-ok" type="button">Começar envio</button></div>`, true);
    const pv = () => { $('#cp-pv').textContent = $('#cp-m').value.replace(/\{nome\}/gi, (primeiro?.nome || '').split(' ')[0] || 'tudo bem').replace(/\{loja\}/gi, S.me.store.name); };
    $('#cp-m').oninput = pv;
    $$('[data-mm]').forEach((b) => { b.onclick = () => { const m = MODELOS_MSG.find((x) => x[0] === b.dataset.mm); $('#cp-n').value = m[1]; $('#cp-m').value = m[2]; pv(); }; });
    $('#cp-ok').onclick = async () => {
      const modo = $('input[name="cp-modo"]:checked').value;
      try {
        const r = await api('POST', '/api/wa/campaigns', { nome: $('#cp-n').value, mensagem: $('#cp-m').value, modo, contatos: ids });
        CT.sel.clear();
        if (modo === 'api') { closeModal(); toast('Envio automático iniciado. Acompanhe em Mensagens enviadas.', 7000); X.render(); return; }
        queueModal(r.id);
      } catch (e) { $('#cp-err').textContent = e.message; $('#cp-err').hidden = false; }
    };
  }
  // Fila do envio assistido: abre cada conversa com a mensagem pronta.
  async function queueModal(id) {
    let W; try { W = await api('GET', `/api/wa/campaigns/${id}`); } catch (e) { return toast(e.message); }
    const pend = W.envios.filter((e) => e.status === 'pendente');
    const feitos = W.envios.length - pend.length;
    const link = (e) => (isMobile() ? e.link_app : e.link);
    modal(`<h3>${esc(W.nome)}</h3>
      <div class="progress"><i style="width:${Math.round((feitos / Math.max(1, W.envios.length)) * 100)}%"></i></div>
      <p>${feitos} de ${W.envios.length} feitos${W.modo === 'api' ? ` · automático (${W.status === 'concluida' ? 'concluído' : 'enviando…'})` : ''}.</p>
      ${W.modo !== 'api' && pend.length ? `<div class="btnrow"><a class="btn primary big" id="q-next" href="${esc(link(pend[0]))}" target="_blank" rel="noopener">Abrir conversa com ${esc(pend[0].nome || pend[0].telefone)} →</a></div><p class="note">Abre o WhatsApp com a mensagem pronta. Aperte Enviar lá e volte aqui: o próximo já fica pronto.</p>` : ''}
      <div class="rglist" style="max-height:44vh;overflow:auto">${W.envios.map((e) => `<div class="rgrow"><span><b>${esc(e.nome || e.telefone)}</b> <span class="sub">${esc(e.telefone)}</span>${e.erro ? `<br><span class="sub neg">${esc(e.erro)}</span>` : ''}</span><span>${{ enviado: '<span class="pill p-ok">enviado</span>', pulado: '<span class="pill p-muted">pulado</span>', falha: '<span class="pill p-bad">falha</span>', pendente: '<span class="pill p-warn">pendente</span>' }[e.status] || ''}</span><span class="btnrow" style="gap:4px">${W.modo !== 'api' && e.status === 'pendente' ? `<a class="btn sm" href="${esc(link(e))}" target="_blank" rel="noopener" data-qo="${e.id}">Abrir</a><button class="btn sm ghost" type="button" data-qs="${e.id}">Pular</button>` : ''}</span></div>`).join('')}</div>
      <div class="modal-foot"><button class="btn" type="button" id="q-close">Fechar</button></div>`, true);
    const mark = async (sid, status) => { await api('PUT', `/api/wa/campaigns/${id}/sends/${sid}`, { status }); setTimeout(() => queueModal(id), 300); };
    if ($('#q-next')) $('#q-next').addEventListener('click', () => mark(pend[0].id, 'enviado'));
    $$('[data-qo]').forEach((a) => a.addEventListener('click', () => mark(Number(a.dataset.qo), 'enviado')));
    $$('[data-qs]').forEach((b) => { b.onclick = () => mark(Number(b.dataset.qs), 'pulado'); });
    $('#q-close').onclick = () => { closeModal(); if (S.view === 'gestao') X.render(); };
    if (W.modo === 'api' && W.status !== 'concluida') setTimeout(() => { if ($('#q-close')) queueModal(id); }, 2500);
  }

  /* ======================= Painel do administrador (v2.4) ======================= */
  const PN = { periodo: 'mes', timer: null };
  X.views.painel = {
    async html() {
      if (!can('gestao')) return '<div class="err">Seu usuário não tem acesso ao painel.</div>';
      const d = await api('GET', `/api/painel?periodo=${PN.periodo}`);
      X._painel = d;
      const fin = can('financeiro');
      const E = d.estoque; const Vd = d.vendas;
      // Valores grandes abreviados para caber numa linha (R$ 106 mil); o valor exato fica no título (passe o mouse).
      const bk = (x) => (Math.abs(x || 0) >= 100000 ? `<span title="${brl(x)}">R$ ${(Math.round(x / 100) / 10).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mil</span>` : brl(x));
      const tile = (k, v, sub = '', go = '', cls = '') => `<button class="pt ${cls}" type="button" ${go ? `data-go2="${go}"` : 'disabled'}><span>${k}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</button>`;
      const box = (t, go, body, cls = '') => `<section class="pbox ${cls}"><header><h3>${t}</h3>${go ? `<button class="linkbtn" type="button" data-go2="${go}">abrir ›</button>` : ''}</header>${body}</section>`;
      const vrow = (v, right, extra = '') => `<div class="pr"><button class="vlink" type="button" data-vp="${v.id}">${esc(v.titulo)}</button>${extra}<span class="prr">${right}</span></div>`;
      const nome = (k) => new Date(k + '-15').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
      const maxM = Math.max(1, ...Vd.meses.map((m) => m.qtd));
      const hora = new Date(d.agora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
      return `<div class="painel">
        <div class="pn-head">
          <div class="pn-title">${S.me.store.logo_file ? `<img src="/media/${esc(S.me.store.logo_file)}" alt="" class="pn-logo">` : ''}<div><h1>Painel</h1><span class="sub">${esc(d.loja.nome)} · atualizado às ${hora} · atualiza sozinho a cada minuto</span></div></div>
          <div class="chips">${[['hoje', 'Hoje'], ['7', '7 dias'], ['mes', 'Mês'], ['30', '30 dias'], ['anterior', 'Mês passado'], ['ano', 'Ano']].map(([k, l]) => `<button class="chip" type="button" data-pp2="${k}" aria-pressed="${d.periodo.p === k}">${l}</button>`).join('')}<button class="chip" type="button" id="pn-full" title="Tela cheia (para projetar)">⛶ Tela cheia</button></div>
        </div>
        <div class="ptiles">
          ${tile('Vendidos', Vd.qtd, `${fmtDate(d.periodo.from)}–${fmtDate(d.periodo.to)}`, 'resultados')}
          ${fin ? tile('Lucro', bk(Vd.lucro), `${pct(Vd.margem)}% de margem`, 'resultados', Vd.lucro < 0 ? 'bad' : 'ok') : tile('Dias p/ vender', Vd.dias, 'média', 'resultados')}
          ${tile('Estoque', E.qtd, fin ? bk(E.valor) : `${E.idade} dias de idade média`, 'estoque')}
          ${tile('Parados', E.parados_qtd, `${d.loja.parado_dias}+ dias`, 'parados', E.parados_qtd ? 'warn' : '')}
        </div>
        <details class="pmais" id="pn-mais" ${(() => { try { return localStorage.getItem('pn-mais') === '1' ? 'open' : ''; } catch { return ''; } })()}>
          <summary>Mais indicadores</summary>
          <div class="ptiles2">
          ${fin ? tile('Faturamento', bk(Vd.faturamento), `ticket ${brl(Vd.ticket)}`, 'resultados') : ''}
          ${fin ? tile('Resultado', bk(Vd.resultado), 'lucro − despesas', 'resultados', Vd.resultado < 0 ? 'bad' : '') : ''}
          ${fin ? tile('Dias p/ vender', Vd.dias, `desconto médio ${pct(Vd.desconto)}%`, 'resultados') : ''}
          ${fin ? tile('Investido', bk(E.investido), `previsto ${bk(E.lucro_previsto)}`, 'gestao:estoque') : ''}
          ${tile('Docs pendentes', d.docs.pendentes, `${d.docs.atrasados} com 30+ dias`, 'gestao:docs', d.docs.atrasados ? 'bad' : '')}
          ${fin ? tile('Contas 15 dias', bk(d.financeiro.contas_total), `${d.financeiro.contas.length} em aberto`, 'gestao:desp', d.financeiro.contas.some((c) => c.vencida) ? 'bad' : '') : ''}
          </div>
        </details>
        <div class="pgrid">
          ${box('Onde atuar agora', '', d.alertas.length ? d.alertas.map((a) => `<button class="palert ${a.nivel}" type="button" data-go2="${a.alvo}"><span>${esc(a.texto)}</span><b>${esc(a.acao)} ›</b></button>`).join('') : '<p class="sub">Tudo em dia. 👍</p>', 'span2')}
          ${d.visitas ? box(`Visitas · hoje ${d.visitas.qtd_hoje} · 7d ${d.visitas.qtd_semana}`, 'agenda', (() => {
            const linha = (x) => `<div class="pr"><span><b class="mono">${x.hoje ? '' : `${x.data_hora.slice(8, 10)}/${x.data_hora.slice(5, 7)} `}${x.data_hora.slice(11, 16)}</b> ${x.lead_id ? `<button class="vlink" type="button" data-lead="${x.lead_id}">${esc(x.lead_nome || x.lead_tel || 'Lead')}</button>` : esc(x.lead_nome || 'Visita')} <span class="sub">${esc(x.tipo_label)}${x.veiculo ? ' · ' + esc(x.veiculo) : ''}${x.vendedor_nome ? ' · ' + esc(x.vendedor_nome) : ''}</span>${x.etapa_label ? ` <span class="pill p-muted" title="Etapa do lead no funil do CRM">${esc(x.etapa_label)}</span>` : ''}</span><span class="prr">${x.status === 'confirmada' ? '<span class="pill p-info">confirmada</span>' : x.status === 'realizada' ? '<span class="pill p-ok">veio</span>' : x.status === 'faltou' ? '<span class="pill p-bad">faltou</span>' : ''}</span></div>`;
            return `<div class="sub" style="margin:2px 0 4px"><b>Hoje</b></div>${d.visitas.hoje.map(linha).join('') || '<p class="sub">Nenhuma visita hoje.</p>'}
              ${d.visitas.semana.length ? `<div class="sub" style="margin:8px 0 4px"><b>Próximos dias</b></div>${d.visitas.semana.map(linha).join('')}` : ''}`;
          })()) : ''}
          ${box('Onde estão os carros', 'gestao:local', `<div class="pchips">${E.locais.map((l) => `<span><b>${l.qtd}</b> ${esc(l.label)}</span>`).join('')}</div>
            <div class="pchips"><span><b>${E.status.publicado || 0}</b> no Marketplace</span><span><b>${E.status.pronto || 0}</b> prontos</span><span><b>${E.status.rascunho || 0}</b> rascunhos</span></div>
            ${E.fora.map((v) => vrow(v, `<span class="${v.atrasado ? 'neg' : ''}">${v.local_dias}d</span>${v.followup_url ? ` <a class="linkbtn" href="${esc(v.followup_url)}" target="_blank" rel="noopener" title="Pedir andamento">💬</a>` : ''}`, ` <span class="sub">${esc(v.parceiro || v.local)}</span>`)).join('') || '<p class="sub">Todos no pátio.</p>'}`)}
          ${d.preparacao ? box(`🔧 Preparação (${d.preparacao.itens})`, 'preparacao', (d.preparacao.itens ? `<p class="sub" style="margin:0 0 2px">${d.preparacao.itens} item(ns) em ${d.preparacao.carros} carro(s)${d.preparacao.atrasados ? ` · <span class="neg">${d.preparacao.atrasados} atrasado(s)</span>` : ''}</p>` : '') + (d.preparacao.lista.map((c) => `<div class="prepcar sm" data-prepvid="${c.id}"><div class="pr"><span><button class="vlink" type="button" data-vp="${c.id}">${esc(c.titulo)}</button> <span class="sub">${esc(c.placa)}</span>${c.status === 'avaliacao' ? ' <span class="pill p-aval">avaliação</span>' : ''}</span><span class="prr"><button class="linkbtn" type="button" data-prepv="${c.id}">abrir</button></span></div>
              ${c.itens.slice(0, 4).map((i) => `<div class="prepi mini ${i.atrasado ? 'late' : ''}"><button class="prepck" type="button" data-prepok="${i.id}" data-feito="0" title="Marcar como feito" aria-label="Marcar como feito"></button><span class="prept">${esc(i.descricao)}${i.status === 'andamento' ? ' <span class="pill p-info">em andamento</span>' : ''}${i.atrasado ? ' <span class="pill p-bad">atrasado</span>' : ''}</span></div>`).join('')}${c.itens.length > 4 ? `<p class="sub" style="margin:2px 0 0 26px">+ ${c.itens.length - 4} item(ns)</p>` : ''}</div>`).join('') || '<p class="sub">Nenhuma pendência de preparação. 👍</p>')
              + (fin && d.preparacao.custo ? `<p class="sub" style="margin-top:6px">Custo previsto: <b>${brl(d.preparacao.custo)}</b></p>` : '')
              + (d.avaliacao?.qtd ? `<div class="pchips" style="margin-top:8px"><span><b>${d.avaliacao.qtd}</b> em avaliação</span></div>` : ''), 'tall') : ''}
          ${box(`Parados (${E.parados_qtd})`, 'parados', E.parados.map((v) => vrow(v, `${v.dias}d · ${brl(v.preco)} <button class="btn sm" type="button" data-of2="${v.id}" title="Oferta sugerida ${brl(v.sugestao)}">Oferta</button>`)).join('') || '<p class="sub">Nenhum carro parado.</p>')}
          ${box('Vendas (6 meses)', 'resultados', `<div class="pbars">${Vd.meses.map((m) => `<div><b>${m.qtd}</b><i style="height:${Math.max(2, Math.round((m.qtd / maxM) * 56))}px"></i><span>${nome(m.mes)}</span></div>`).join('')}</div>
            ${Vd.vendedores.length ? `<div class="pchips">${Vd.vendedores.map((g, i) => `<span>${i === 0 ? '🏆 ' : ''}${esc(g.nome)} <b>${g.qtd}</b></span>`).join('')}</div>` : ''}`)}
          ${box('Últimas vendas', 'resultados', Vd.lista.map((l) => vrow(l, `${fmtDate(l.data)}${fin && l.valor ? ` · ${brl(l.valor)}` : ''}${fin && l.lucro !== null ? ` · <span class="${l.lucro < 0 ? 'neg' : 'pos'}">${brl(l.lucro)}</span>` : ''}`)).join('') || '<p class="sub">Sem vendas no período.</p>')}
          ${box('Documentação', 'gestao:docs', d.docs.lista.map((x) => vrow(x, `<span class="${x.dias > 30 ? 'neg' : ''}">${x.dias}d</span>`, ` <span class="sub">${esc(x.status)}</span>`)).join('') || '<p class="sub">Nenhum documento pendente.</p>')}
          ${box('Republicação e anúncios', 'republicacao', `<div class="pchips"><span><b>${d.publicacao.publicados}</b> publicados</span><span><b>${d.publicacao.prontos_republicar}</b> para republicar</span><span><b>${d.publicacao.fila}</b> na fila</span>${d.publicacao.falhas ? `<span class="neg"><b>${d.publicacao.falhas}</b> com erro</span>` : ''}</div><p class="sub">${d.publicacao.agenda ? `Agenda: ${esc(d.publicacao.agenda)}` : 'Republicação agendada desligada.'}</p>`)}
          ${box('Campanhas pagas', 'campanhas', `<div class="pchips"><span><b>${d.campanhas.ativas}</b> ativas</span>${fin ? `<span><b>${brl(d.campanhas.verba_dia)}</b>/dia</span>` : ''}</div>${d.campanhas.lista.map((c) => `<div class="pr"><span>${esc(c.nome)}</span><span class="prr sub">${esc(c.status)}</span></div>`).join('')}`)}
          ${fin ? box('Contas a pagar (15 dias)', 'gestao:desp', d.financeiro.contas.map((c) => `<div class="pr"><span>${esc(c.descricao)}</span><span class="prr ${c.vencida ? 'neg' : ''}">${fmtDate(c.data)} · ${brl(c.valor)} <button class="btn sm" type="button" data-pay2="${c.id}">Pago</button></span></div>`).join('') + `<p class="sub">Despesas no período: ${brl(d.financeiro.despesas)}${d.financeiro.comissoes ? ` · comissões ${brl(d.financeiro.comissoes)}` : ''}</p>`) : ''}
        </div>
      </div>`;
    },
    bind() {
      clearInterval(PN.timer);
      PN.timer = setInterval(() => { if (S.view === 'painel' && !$('#scrim') && !document.hidden) X.render(); else if (S.view !== 'painel') clearInterval(PN.timer); }, 60000);
      $$('[data-pp2]').forEach((b) => { b.onclick = () => { PN.periodo = b.dataset.pp2; X.render(); }; });
      $('#pn-mais') && $('#pn-mais').addEventListener('toggle', (e) => { try { localStorage.setItem('pn-mais', e.target.open ? '1' : '0'); } catch {} });
      $('#pn-full') && ($('#pn-full').onclick = () => { if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen?.(); });
      $$('[data-go2]').forEach((b) => {
        b.onclick = (e) => {
          if (e.target.closest('a,[data-of2],[data-pay2],[data-vp],[data-lead],[data-prepv],[data-prepok]') && e.target.closest('a,[data-of2],[data-pay2],[data-vp],[data-lead],[data-prepv],[data-prepok]') !== b) return;
          const [view, tab] = b.dataset.go2.split(':');
          if (view === 'parados') return stalledModal(S.vehicles.filter((v) => v.parado));
          if (view === 'contas') { gTab = 'desp'; return X.go('gestao'); }
          if (view === 'docs') { gTab = 'docs'; return X.go('gestao'); }
          if (view === 'fora' || view === 'preparacao') { gTab = 'local'; return X.go('gestao'); }
          if (view === 'posvenda') { gTab = 'contatos'; CT.filtro = 'posvenda'; return X.go('gestao'); }
          if (view === 'agenda') { CR.tab = 'agenda'; return X.go('crm'); }
          if (tab) gTab = tab;
          X.go(view);
        };
      });
      $$('#main [data-lead]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); leadModal(Number(b.dataset.lead)); }; });
      $$('[data-of2]').forEach((b) => { b.onclick = (e) => { e.stopPropagation(); offerModal(S.vehicles.find((v) => v.id === Number(b.dataset.of2))); }; });
      $$('[data-pay2]').forEach((b) => { b.onclick = async (e) => { e.stopPropagation(); await api('PUT', `/api/expenses/${b.dataset.pay2}/pago`, {}); toast('Conta paga'); X.render(); }; });
    },
  };

  /* ---------- Configuração do WhatsApp automático (API oficial) ---------- */
  async function waConfigPanel() {
    if (!can('config') || $('#cfgWa')) return;
    const c = await api('GET', '/api/wa/config').catch(() => null); if (!c || $('#cfgWa')) return;
    $('#cfgV2')?.insertAdjacentHTML('beforeend', `<div class="panel" id="cfgWa"><h2>WhatsApp automático (opcional)</h2>
      <p class="lead">Para mandar mensagens em massa <b>sem clicar uma a uma</b>, use a API oficial do WhatsApp (Meta). Ela é paga por conversa e exige um número só para isso e um modelo de mensagem aprovado. Sem isso, o envio assistido (gratuito) continua funcionando em Gestão &gt; Contatos.</p>
      ${c.configurado ? `<div class="okbox">Ativo: modelo <b>${esc(c.template)}</b> (${esc(c.lang)}), número ${esc(c.phone_id)}.</div>` : ''}
      <ol class="steps-list"><li>No <b>business.facebook.com</b> &gt; WhatsApp Manager, adicione um número e crie um modelo de <b>Marketing</b> com o texto: <code>Olá {{1}}, {{2}}</code> (idioma Português BR). Aguarde a aprovação.</li>
        <li>No app da Meta (developers.facebook.com) &gt; WhatsApp &gt; Configuração da API, copie o <b>ID do número de telefone</b> e gere um <b>token permanente</b> (usuário do sistema).</li><li>Cole abaixo e salve.</li></ol>
      <div class="fields">
        <div class="f w3"><label for="wa-tk">Token de acesso</label><input id="wa-tk" type="password" placeholder="${c.configurado ? '•••••• (deixe em branco para manter)' : 'EAAG…'}" autocomplete="off"></div>
        <div class="f w3"><label for="wa-ph">ID do número de telefone</label><input id="wa-ph" value="${esc(c.phone_id)}" inputmode="numeric"></div>
        <div class="f"><label for="wa-tp">Nome do modelo</label><input id="wa-tp" value="${esc(c.template)}" placeholder="campanha_loja"></div>
        <div class="f"><label for="wa-lg">Idioma</label><input id="wa-lg" value="${esc(c.lang)}"></div>
        <div class="f"><label for="wa-pr">Variáveis no modelo</label><select id="wa-pr">${opt([['2', '2: {{1}} nome, {{2}} mensagem'], ['1', '1: {{1}} mensagem'], ['0', 'Nenhuma (texto fixo)']], String(c.params))}</select></div>
      </div>
      <div class="form-foot">${c.configurado ? '<button class="btn ghost danger" type="button" id="wa-rm">Desativar</button>' : ''}<button class="btn primary" type="button" id="wa-ok">Salvar</button></div></div>`);
    $('#wa-ok').onclick = async () => {
      try { const r = await api('PUT', '/api/wa/config', { token: $('#wa-tk').value, phone_id: $('#wa-ph').value, template: $('#wa-tp').value, lang: $('#wa-lg').value, params: $('#wa-pr').value }); toast(r.ativacao === 'ok' ? 'WhatsApp salvo e assistente ativado: já pode testar mandando uma mensagem para o número da loja.' : r.ativacao ? `WhatsApp salvo. Assistente: ${r.ativacao}` : 'WhatsApp automático salvo', 8000); $('#cfgWa').remove(); $('#cfgWaBot')?.remove(); waConfigPanel(); }
      catch (e) { toast(e.message, 6000); }
    };
    if ($('#wa-rm')) $('#wa-rm').onclick = async () => { await api('PUT', '/api/wa/config', { remover: true }); $('#cfgWa').remove(); waConfigPanel(); };
    waBotPanel();
  }

  /* ---- Assistente respondendo no WhatsApp (v2.11) ---- */
  async function waBotPanel() {
    if ($('#cfgWaBot')) return;
    const W = await api('GET', '/api/wa/bot').catch(() => null); if (!W || $('#cfgWaBot')) return;
    const passo = (ok, t) => `<li>${ok ? '✅' : '⬜'} ${t}</li>`;
    $('#cfgWa')?.insertAdjacentHTML('afterend', `<div class="panel" id="cfgWaBot"><h2>WhatsApp: assistente responde os clientes</h2>
      <p class="lead">Com a API oficial ligada, as mensagens que chegam no número da loja são respondidas pelo mesmo assistente do site: tira dúvidas, manda fotos dos carros, agenda a visita e cria o lead no CRM. Quando o cliente pede um atendente, ou um vendedor responde pelo GiroAuto, o assistente pausa naquela conversa.</p>
      ${W.ativo && W.inscrito ? `<div class="okbox">Ativo. ${W.ultima ? `Última mensagem recebida: ${dhu(W.ultima)}.` : 'Ainda não chegou nenhuma mensagem.'} ${W.conversas_7d} conversa(s) em 7 dias.</div>` : ''}
      <ol class="steps-list" style="list-style:none;padding-left:0">
        ${passo(W.pronto, 'Token e ID do número salvos no quadro "WhatsApp automático" acima.')}
        ${passo(W.inscrito && W.webhook === 'ok', '<b>Clique em "Ativar recebimento"</b>: o GiroAuto descobre a conta do WhatsApp (WABA), configura o webhook no app da Meta e liga o assistente, tudo sozinho.')}
        ${W.webhook && W.webhook !== 'ok' ? `<li>⚠️ ${W.webhook === 'outro_app' ? 'O número está em outro app da Meta: configure o webhook manualmente nesse app (abaixo).' : `A Meta não aceitou configurar o webhook sozinha (${esc(W.webhook.replace(/^erro: /, ''))}). Faça o passo manual abaixo.`}</li>` : ''}
      </ol>
      <details ${W.webhook && W.webhook !== 'ok' ? 'open' : ''}><summary class="note" style="cursor:pointer">Configuração manual (só se a automática não funcionar)</summary><ol class="steps-list" style="list-style:none;padding-left:0">
        ${W.verify_token ? passo(false, `<b>Uma vez só, no app da Meta</b> (developers.facebook.com &gt; seu app &gt; WhatsApp &gt; Configuração &gt; Webhook): <b>URL de retorno</b> <code>${esc(W.webhook_url)}</code> e <b>Token de verificação</b> <code>${esc(W.verify_token)}</code>. Clique em Verificar e salvar e, em <b>Campos do webhook</b>, assine <b>messages</b>.`) : passo(false, 'O administrador do sistema configura o webhook no app da Meta (uma vez só).')}
        ${passo(!!W.waba_id, 'Se pedir, informe o ID da conta do WhatsApp Business (WABA) — está em WhatsApp &gt; Configuração da API, abaixo do número — e clique de novo em "Ativar recebimento".')}
      </ol></details>
      ${W.pronto ? '<div id="wb-num" class="note">Conferindo o número na Meta…</div>' : ''}
      <div class="fields">
        <div class="f w3"><label for="wb-waba">ID da conta do WhatsApp Business (WABA)</label><input id="wb-waba" value="${esc(W.waba_id)}" inputmode="numeric"></div>
        <div class="f w3"><label for="wb-sec">Chave secreta do app (só se o número estiver em outro app da Meta)</label><input id="wb-sec" type="password" autocomplete="new-password" placeholder="${W.tem_app_secret ? '•••••• (guardada)' : 'opcional'}"></div>
        <label class="f w6" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="wb-on" ${W.ativo ? 'checked' : ''} style="width:auto"> Assistente responde no WhatsApp</label>
      </div>
      <div class="form-foot"><button class="btn" type="button" id="wb-sub">Ativar recebimento</button><button class="btn primary" type="button" id="wb-save">Salvar</button></div></div>`);
    const body = () => ({ waba_id: $('#wb-waba').value, ativo: $('#wb-on').checked, ...($('#wb-sec').value ? { app_secret: $('#wb-sec').value } : {}) });
    const reload = () => { $('#cfgWaBot')?.remove(); waBotPanel(); };
    $('#wb-save').onclick = async () => { try { await api('PUT', '/api/wa/bot', body()); toast('Assistente no WhatsApp salvo'); reload(); } catch (e) { toast(e.message, 7000); } };
    $('#wb-sub').onclick = async () => { try { await api('PUT', '/api/wa/bot', { ...body(), inscrever: true }); toast('Recebimento ativado: a Meta vai mandar as mensagens para o GiroAuto.', 6000); reload(); } catch (e) { toast(e.message, 8000); } };
    if (W.pronto) waNumeroBox();
  }

  /* ---- Verificar e registrar o número na Meta (v2.11.5) ---- */
  async function waNumeroBox(N) {
    const box = $('#wb-num'); if (!box) return;
    if (!N) {
      try { N = await api('GET', '/api/wa/numero'); }
      catch (e) { box.className = 'err'; box.innerHTML = `Não consegui conferir o número na Meta: ${esc(e.message)}`; return; }
    }
    const tel = N.numero ? `<b>${esc(N.numero)}</b>${N.nome ? ` (${esc(N.nome)})` : ''}` : `ID ${esc(N.phone_id)}`;
    if (N.registrado) {
      box.className = 'okbox';
      box.innerHTML = `Número ${tel} verificado e registrado na Meta: pronto para receber e enviar mensagens.${N.nome_status && !/APPROVED|AVAILABLE/i.test(N.nome_status) ? ` Nome de exibição em análise pela Meta (${esc(N.nome_status)}).` : ''}`;
      return;
    }
    box.className = 'panel'; box.style.margin = '12px 0';
    box.innerHTML = `<h3 style="margin-top:0">Verificar o número na Meta</h3>
      <p class="lead">O número ${tel} ainda ${N.verificado ? 'não foi <b>registrado</b> na API' : 'está <b>não verificado</b>'}: enquanto isso, nenhuma mensagem entra nem sai por ele. ${N.verificado ? 'Clique em <b>Registrar número</b>.' : 'Peça o código, digite o que chegar no celular desse número e clique em <b>Confirmar</b>. O GiroAuto confirma e registra o número sozinho.'}</p>
      ${N.verificado ? '' : `<div class="fields">
        <div class="f w3"><label for="wn-met">Receber o código por</label><select id="wn-met">${opt([['SMS', 'SMS'], ['VOICE', 'Ligação']], 'SMS')}</select></div>
        <div class="f w3"><label for="wn-cod">Código recebido</label><input id="wn-cod" inputmode="numeric" autocomplete="one-time-code" maxlength="8" placeholder="123456"></div>
      </div>`}
      <div class="form-foot">${N.verificado ? '<button class="btn primary" type="button" id="wn-reg">Registrar número</button>' : '<button class="btn" type="button" id="wn-ped">Pedir código</button><button class="btn primary" type="button" id="wn-ok">Confirmar</button>'}</div>`;
    const busy = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message, 9000); } finally { btn.disabled = false; } };
    if ($('#wn-ped')) $('#wn-ped').onclick = (ev) => busy(ev.currentTarget, async () => { const r = await api('POST', '/api/wa/numero/codigo', { metodo: $('#wn-met').value }); toast(r.metodo === 'VOICE' ? 'Pedido feito: o número vai receber uma ligação com o código.' : 'Pedido feito: o código chega por SMS no celular desse número.', 7000); $('#wn-cod').focus(); });
    if ($('#wn-ok')) $('#wn-ok').onclick = (ev) => busy(ev.currentTarget, async () => { const r = await api('POST', '/api/wa/numero/verificar', { codigo: $('#wn-cod').value }); toast('Número verificado e registrado na Meta.', 7000); waNumeroBox(r); });
    if ($('#wn-reg')) $('#wn-reg').onclick = (ev) => busy(ev.currentTarget, async () => { const r = await api('POST', '/api/wa/numero/registrar', {}); toast('Número registrado na Meta.', 7000); waNumeroBox(r); });
  }

  /* ======================= Sugestões e erros (todos) ======================= */
  async function feedbackModal() {
    const F = await api('GET', '/api/feedback').catch(() => ({ itens: [], tipos: {} }));
    const tipos = Object.entries(F.tipos || { erro: 'Erro / problema', melhoria: 'Melhoria', funcionalidade: 'Nova funcionalidade', duvida: 'Dúvida', outro: 'Outro' });
    const telaAtual = ({ painel: 'Painel', estoque: 'Estoque', novo: 'Cadastro do veículo', republicacao: 'Republicação', campanhas: 'Campanhas', gestao: 'Gestão', crm: 'CRM', contratos: 'Contratos', resultados: 'Resultados', equipe: 'Equipe', config: 'Configurações' })[S.view] || S.view || '';
    modal(`<h3>Sugestões e erros</h3>
      <p class="lead">Conte o que deu errado ou o que poderia ser melhor. Toda mensagem é lida pelo desenvolvedor e a resposta aparece aqui embaixo.</p>
      <div class="chips" role="radiogroup">${tipos.map(([k, l], i) => `<label class="chip"><input type="radio" name="fb-t" value="${k}" ${i === 0 ? 'checked' : ''}> ${esc(l)}</label>`).join('')}</div>
      <div class="fields">
        <div class="f w6"><label for="fb-ti">Resumo</label><input id="fb-ti" maxlength="140" placeholder="Ex.: a busca pela placa não preencheu o modelo"></div>
        <div class="f w6"><label for="fb-de">Detalhes</label><textarea id="fb-de" rows="4" placeholder="O que você fez, o que esperava e o que aconteceu. Para ideias: como imagina que funcione."></textarea></div>
        <div class="f w3"><label for="fb-te">Onde (tela)</label><input id="fb-te" value="${esc(telaAtual)}"></div>
      </div>
      <div class="err" id="fb-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button><button class="btn primary" id="fb-ok" type="button">Enviar</button></div>
      ${F.itens.length ? `<h4>Enviados pela loja</h4><div class="timeline">${F.itens.map((f) => `<div><b>${esc(f.titulo)}</b> <span class="pill ${f.status === 'feito' ? 'p-ok' : f.status === 'descartado' ? 'p-muted' : f.status === 'novo' ? 'p-warn' : 'p-info'}">${esc(f.status_label)}</span> <span class="sub">${esc(f.tipo_label)} · ${fmtDate(f.created_at)}</span>${f.resposta ? `<br><span class="sub">💬 Resposta: ${esc(f.resposta)}</span>` : ''}</div>`).join('')}</div>` : ''}`, true);
    $('#fb-ok').onclick = async () => {
      try {
        await api('POST', '/api/feedback', { tipo: $('input[name="fb-t"]:checked').value, titulo: $('#fb-ti').value, descricao: $('#fb-de').value, tela: $('#fb-te').value, versao: S.me.version, navegador: navigator.userAgent });
        toast('Obrigado! Recebemos seu apontamento.'); feedbackModal();
      } catch (e) { $('#fb-err').textContent = e.message; $('#fb-err').hidden = false; }
    };
  }

  /* ======================= Desenvolvedor (v2.7) ======================= */
  const DV = { tab: 'lojas', st: 'abertos', tp: '' };
  const quando = (d) => { if (!d) return '—'; const dias = Math.floor((Date.now() - Date.parse(String(d).replace(' ', 'T') + (String(d).includes('Z') ? '' : 'Z'))) / 864e5); return dias <= 0 ? 'hoje' : dias === 1 ? 'ontem' : `há ${dias} dias`; };
  X.views.dev = {
    async html() {
      if (!S.me.user.is_admin) return '<div class="err">Acesso só para o desenvolvedor do sistema.</div>';
      const [O, F] = await Promise.all([api('GET', '/api/dev/overview'), api('GET', '/api/dev/feedback')]);
      X._dev = { O, F };
      const k = O.kpis;
      const t = (l, v, sub = '', cls = '') => `<div class="pt ${cls}" style="cursor:default"><span>${l}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
      const abertos = ['novo', 'analise', 'planejado', 'andamento'];
      const fb = F.itens.filter((f) => (DV.st === 'abertos' ? abertos.includes(f.status) : DV.st ? f.status === DV.st : true) && (!DV.tp || f.tipo === DV.tp));
      let body = '';
      if (DV.tab === 'lojas') {
        body = `<div class="table-wrap"><table class="tbl compact devt"><thead><tr><th>Loja</th><th>Dono</th><th>Cadastro</th><th>Último acesso</th><th class="r">Usuários</th><th class="r">Estoque</th><th class="r">Publicados</th><th class="r">Vendas 30d</th><th class="r">Fatur. 30d</th><th>Extensão</th><th>Meta</th><th class="r">Contatos</th><th class="r">Apont.</th></tr></thead><tbody>
          ${O.lojas.map((l) => `<tr><td><button class="vlink" type="button" data-dl="${l.id}">${esc(l.name)}</button><br><span class="sub">${esc([l.city, l.state].filter(Boolean).join('/'))}${l.whatsapp ? ` · <a class="link" href="${esc(waLink(l.whatsapp))}" target="_blank" rel="noopener">WhatsApp</a>` : ''}</span></td>
            <td>${esc(l.nome_dono || '')}<br><span class="sub">${esc(l.email_dono || '')}</span></td><td>${fmtDate(l.created_at)}</td>
            <td><span class="${l.ultimo_acesso && Date.now() - Date.parse(l.ultimo_acesso.replace(' ', 'T') + 'Z') > 14 * 864e5 ? 'neg' : ''}">${quando(l.ultimo_acesso)}</span></td>
            <td class="r">${l.usuarios}</td><td class="r">${l.estoque}</td><td class="r">${l.publicados}</td><td class="r">${l.vendidos_30}</td><td class="r">${brl(l.faturamento_30)}</td>
            <td>${l.extensao_vista ? quando(l.extensao_vista) : '<span class="sub">não pareada</span>'}</td><td>${l.meta_ok ? '<span class="pill p-ok">ok</span>' : '<span class="sub">—</span>'}</td>
            <td class="r">${l.contatos}</td><td class="r">${l.feedbacks}</td></tr>`).join('') || '<tr><td colspan="13" class="sub">Nenhuma loja.</td></tr>'}</tbody></table></div>`;
      }
      if (DV.tab === 'feedback') {
        body = `<div class="toolbar" style="gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <div class="chips">${[['abertos', 'Abertos'], ['novo', 'Novos'], ['feito', 'Feitos'], ['descartado', 'Descartados'], ['', 'Todos']].map(([s2, l]) => `<button class="chip" type="button" data-dst="${s2}" aria-pressed="${DV.st === s2}">${l}</button>`).join('')}</div>
            <select id="dv-tp" style="width:auto"><option value="">Todos os tipos</option>${Object.entries(F.tipos).map(([k2, l]) => `<option value="${k2}" ${DV.tp === k2 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
          <div class="fblist">${fb.map((f) => `<div class="fbitem ${f.tipo === 'erro' ? 'erro' : ''}">
              <div class="fbh"><b>${esc(f.titulo)}</b><span class="pill ${f.tipo === 'erro' ? 'p-bad' : f.tipo === 'funcionalidade' ? 'p-info' : 'p-muted'}">${esc(f.tipo_label)}</span><span class="sub">${esc(f.loja || '—')} · ${esc(f.usuario || '')} ${f.email ? `(${esc(f.email)})` : ''} · ${fmtDate(f.created_at)}${f.tela ? ` · tela: ${esc(f.tela)}` : ''}${f.versao ? ` · v${esc(f.versao)}` : ''}</span></div>
              ${f.descricao ? `<p class="fbd">${esc(f.descricao)}</p>` : ''}
              <div class="fields fbf"><div class="f"><label>Situação</label><select data-fs="${f.id}">${opt(Object.entries(F.status), f.status)}</select></div><div class="f"><label>Prioridade</label><select data-fp="${f.id}">${opt(Object.entries(F.prioridades), f.prioridade || '')}</select></div>
                <div class="f w3"><label>Resposta para a loja</label><input data-fr="${f.id}" value="${esc(f.resposta || '')}" placeholder="Aparece para a loja em Sugestões e erros"></div>
                <div class="f" style="align-self:end"><button class="btn sm primary" type="button" data-fsave="${f.id}">Salvar</button></div></div></div>`).join('') || '<p class="sub">Nenhum apontamento com esses filtros.</p>'}</div>`;
      }
      if (DV.tab === 'atividade') {
        const max = Math.max(1, ...O.meses.map((m) => Math.max(m.lojas, m.vendas)));
        const nm = (x) => new Date(x + '-15').toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
        body = `<div class="grid2 eq"><div class="panel"><h2>Últimos 6 meses</h2><div class="table-wrap"><table class="tbl compact"><thead><tr><th>Mês</th><th class="r">Novas lojas</th><th class="r">Veículos cadastrados</th><th class="r">Vendas</th></tr></thead><tbody>${O.meses.map((m) => `<tr><td>${nm(m.mes)}</td><td class="r">${m.lojas}</td><td class="r">${m.veiculos}</td><td class="r">${m.vendas}</td></tr>`).join('')}</tbody></table></div><span class="sub" hidden>${max}</span></div>
          <div class="panel"><h2>Atividade recente (todas as lojas)</h2><div class="timeline" style="max-height:420px">${O.eventos.map((e) => `<div><b>${esc(e.loja)}</b>: ${esc(e.message)} <span class="sub">${fmtDate(e.created_at)} · ${quando(e.created_at)}</span></div>`).join('') || '<p class="sub">Sem eventos.</p>'}</div></div></div>`;
      }
      return `<div class="head"><div><h1>Desenvolvedor</h1><p>Visão geral do GiroAuto v${esc(O.versao)}: lojas, uso e apontamentos dos usuários. Só você vê esta tela.</p></div></div>
        <div class="ptiles">
          ${t('Lojas', k.lojas, `${k.novas_30} novas em 30 dias`)}${t('Ativas 7 dias', k.ativas_7, `${k.ativas_30} em 30 dias`, k.ativas_7 ? 'ok' : '')}${t('Usuários', k.usuarios, `${k.usuarios_7} acessaram em 7 dias`)}
          ${t('Veículos', k.veiculos, `${k.estoque} em estoque · ${k.publicados} publicados`)}${t('Vendas 30 dias', k.vendidos_30, brl(k.faturamento_30))}
          ${t('Publicações 30d', k.publicacoes_30, `${k.falhas_30} falhas`, k.falhas_30 > k.publicacoes_30 ? 'warn' : '')}${t('Extensões ativas', k.extensoes_ativas, `${k.meta_conectadas} com Meta`)}
          ${t('Contatos', k.contatos, `${k.mensagens} mensagens enviadas`)}${t('Apontamentos', k.feedback_abertos, `${k.feedback_novos} novos`, k.feedback_novos ? 'warn' : '')}
        </div>
        <div class="chips tabs" style="margin:10px 0">${[['lojas', `Lojas (${k.lojas})`], ['feedback', `Sugestões e erros (${k.feedback_abertos})`], ['atividade', 'Atividade']].map(([k2, l]) => `<button class="chip" type="button" data-dt="${k2}" aria-pressed="${DV.tab === k2}">${l}</button>`).join('')}</div>
        ${body}`;
    },
    bind() {
      $$('[data-dt]').forEach((b) => { b.onclick = () => { DV.tab = b.dataset.dt; X.render(); }; });
      $$('[data-dst]').forEach((b) => { b.onclick = () => { DV.st = b.dataset.dst; X.render(); }; });
      $('#dv-tp') && ($('#dv-tp').onchange = () => { DV.tp = $('#dv-tp').value; X.render(); });
      $$('[data-fsave]').forEach((b) => {
        b.onclick = async () => {
          const id = b.dataset.fsave;
          try { await api('PUT', `/api/dev/feedback/${id}`, { status: $(`[data-fs="${id}"]`).value, prioridade: $(`[data-fp="${id}"]`).value, resposta: $(`[data-fr="${id}"]`).value }); toast('Apontamento atualizado'); X.render(); }
          catch (e) { toast(e.message); }
        };
      });
      $$('[data-dl]').forEach((b) => { b.onclick = () => devStoreModal(Number(b.dataset.dl)); });
    },
  };
  async function devStoreModal(id) {
    let D; try { D = await api('GET', `/api/dev/stores/${id}`); } catch (e) { return toast(e.message); }
    const st = Object.fromEntries(D.status.map((x) => [x.status, x.n]));
    modal(`<h3>${esc(D.loja.name)} <span class="sub">${esc([D.loja.city, D.loja.state].filter(Boolean).join('/'))}</span></h3>
      <p class="sub">Cadastrada em ${fmtDate(D.loja.created_at)} · publicação: ${esc(D.loja.pub_mode || '—')} · <a class="link" href="/v/${esc(D.loja.slug)}" target="_blank" rel="noopener">vitrine</a></p>
      <div class="pchips"><span><b>${st.rascunho || 0}</b> rascunhos</span><span><b>${st.pronto || 0}</b> prontos</span><span><b>${st.publicado || 0}</b> publicados</span><span><b>${st.vendido || 0}</b> vendidos</span></div>
      <h4>Usuários</h4><div class="rglist">${D.usuarios.map((u) => `<div class="rgrow"><span><b>${esc(u.name)}</b> <span class="sub">${esc(u.email)} · ${u.role === 'admin' ? 'administrador' : 'vendedor'}${u.active ? '' : ' · desativado'}</span></span><span class="sub">último acesso: ${quando(u.last_seen)}</span><span></span></div>`).join('')}</div>
      <h4>Extensão</h4><p class="sub">${D.extensao.length ? D.extensao.map((x) => `${esc(x.label)} · vista ${quando(x.last_seen)}`).join(' · ') : 'Não pareada.'}</p>
      ${D.feedback.length ? `<h4>Apontamentos</h4><div class="timeline">${D.feedback.map((f) => `<div><b>${esc(f.titulo)}</b> <span class="sub">${esc(f.tipo_label)} · ${esc(f.status_label)} · ${fmtDate(f.created_at)}</span></div>`).join('')}</div>` : ''}
      <h4>Atividade recente</h4><div class="timeline">${D.eventos.map((e) => `<div>${esc(e.message)} <span class="sub">${fmtDate(e.created_at)}</span></div>`).join('') || '<p class="sub">Sem eventos.</p>'}</div>
      <div class="modal-foot"><button class="btn primary" data-close type="button">Fechar</button></div>`, true);
  }

  /* ======================= CRM (v2.9) ======================= */
  const CR = { tab: 'funil', q: '', origem: '', vend: '', meus: false, meta: null, resumoEm: 0 };
  const podeCrm = () => can('vender') || can('gestao');
  const quandoCurto = (d) => {
    if (!d) return '';
    const min = Math.floor((Date.now() - Date.parse(String(d).replace(' ', 'T') + (String(d).includes('Z') ? '' : 'Z'))) / 60000);
    if (min < 1) return 'agora'; if (min < 60) return `${min} min`; if (min < 1440) return `${Math.floor(min / 60)} h`; return `${Math.floor(min / 1440)} d`;
  };
  const dh = (s) => { const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); return m ? `${m[3]}/${m[2]} ${m[4]}:${m[5]}` : fmtDate(s); };
  const hojeBr = () => new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10);
  // Datas gravadas pelo servidor (UTC) mostradas no horário local; data_hora de visitas/tarefas já é local.
  const dhu = (s) => { if (!s) return ''; const d = new Date(String(s).replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(String(s)) ? '' : 'Z')); return isNaN(d) ? String(s) : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`; };
  const primeiroNome = (n) => String(n || '').trim().split(/\s+/)[0] || '';
  const tempIco = { quente: '🔥', morno: '🌤️', frio: '❄️' };
  const WA_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#25D366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2z"/><path fill="#fff" d="M8.6 7.2c.2-.4.4-.4.7-.4h.5c.2 0 .4 0 .6.5l.8 1.9c.1.2.1.4 0 .6l-.4.6c-.1.2-.2.3 0 .6.5.9 1.2 1.6 2 2.1.3.2.5.2.7 0l.6-.7c.2-.2.4-.2.6-.1l1.8.9c.3.1.4.2.4.4 0 .5-.1 1.1-.6 1.5-.5.4-1.2.7-2 .6-1.4-.2-2.9-.9-4.2-2.2C8.9 12.2 8 10.7 7.8 9.4c-.1-.9.3-1.7.8-2.2z"/></svg>';
  async function crMeta(force) {
    if (!CR.meta || force) CR.meta = await api('GET', '/api/crm/meta');
    return CR.meta;
  }
  function waLead(l, veic) {
    const msg = `Olá${l.nome ? ' ' + primeiroNome(l.nome) : ''}! Aqui é ${primeiroNome(S.me.user.name)}, da ${S.me.store.name}.${veic ? ` Vi seu interesse no ${veic}.` : ''} Como posso te ajudar?`;
    return waLink(l.telefone, msg);
  }
  function waVisita(x) {
    const [d, h] = String(x.data_hora).split(' ');
    const dia = d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '';
    const msg = `Olá${x.lead_nome ? ' ' + primeiroNome(x.lead_nome) : ''}! Aqui é da ${S.me.store.name}. Confirmando sua ${(x.tipo_label || 'visita').toLowerCase()} em ${dia} às ${String(h || '').slice(0, 5)}${x.veiculo ? ` para ver o ${x.veiculo}` : ''}.${S.me.store.address ? ` Endereço: ${S.me.store.address}${S.me.store.city ? ', ' + S.me.store.city : ''}.` : ''} Podemos confirmar?`;
    return waLink(x.lead_tel, msg);
  }

  X.views.crm = {
    async html() {
      if (!podeCrm()) return '<div class="err">Seu acesso não inclui o CRM.</div>';
      const M = await crMeta(true);
      const R = M.resumo;
      const tabs = [['funil', 'Funil'], ['agenda', 'Agenda'], ['tarefas', 'Tarefas'], ['assistente', '🤖 Assistente do site'], ['portais', '✉️ Portais (e-mail)'], can('gestao') && ['relatorio', 'Relatório'], can('config') && ['config', 'Configurar']].filter(Boolean);
      if (!tabs.some((t) => t[0] === CR.tab)) CR.tab = 'funil';
      let body = '';
      if (CR.tab === 'funil') body = await crFunil(M);
      if (CR.tab === 'agenda') body = await crAgenda(M);
      if (CR.tab === 'tarefas') body = await crTarefas(M);
      if (CR.tab === 'relatorio') body = await crRelatorio(M);
      if (CR.tab === 'config') body = crConfig(M);
      if (CR.tab === 'assistente') body = await crAssistente();
      if (CR.tab === 'portais') body = await crPortais();
      const t = (l, v, sub, cls, go) => `<div class="pt ${cls || ''}" ${go ? `data-crgo="${go}" role="button" tabindex="0"` : 'style="cursor:default"'}><span>${l}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
      return `<div class="head"><div><h1>CRM</h1><p>Todos os interessados num lugar só: do site, do QR code no carro, do assistente, dos portais e os que você cadastrar. Cada lead tem histórico, vendedor, visitas e tarefas.</p></div>
          <div class="btnrow"><button class="btn primary" type="button" id="crNovo">+ Novo lead</button></div></div>
        <div class="pgrid crk">${t('Novos', R.novos, 'esperando atendimento', R.novos ? 'warn' : '', 'funil')}${t('Sem resposta', R.atrasados, `há mais de ${M.config.sla_min} min`, R.atrasados ? 'bad' : '', 'funil')}${t('Visitas hoje', R.visitas_hoje, '', '', 'agenda')}${t('Tarefas vencidas', R.tarefas_vencidas, '', R.tarefas_vencidas ? 'warn' : '', 'tarefas')}</div>
        <div class="chips tabs" style="margin:12px 0">${tabs.map(([k, l]) => `<button class="chip" type="button" data-crt="${k}" aria-pressed="${k === CR.tab}">${l}</button>`).join('')}</div>${body}`;
    },
    bind() {
      $$('[data-crt]').forEach((b) => { b.onclick = () => { CR.tab = b.dataset.crt; X.render(); }; });
      $$('[data-crgo]').forEach((b) => { b.onclick = () => { CR.tab = b.dataset.crgo; X.render(); }; });
      if ($('#crNovo')) $('#crNovo').onclick = () => novoLeadModal();
      $$('[data-lead]').forEach((b) => { b.addEventListener('click', (e) => { if (e.target.closest('a,[data-noopen]')) return; leadModal(Number(b.dataset.lead)); }); });
      if (CR.tab === 'funil') crFunilBind();
      if (CR.tab === 'agenda') crAgendaBind();
      if (CR.tab === 'tarefas') crTarefasBind();
      if (CR.tab === 'relatorio') crRelBind();
      if (CR.tab === 'config') crConfigBind();
      if (CR.tab === 'assistente') crAssistenteBind();
      if (CR.tab === 'portais') crPortaisBind();
    },
  };

  /* ---- Funil (kanban) ---- */
  async function crFunil(M) {
    const p = new URLSearchParams();
    if (CR.origem) p.set('origem', CR.origem);
    if (CR.vend) p.set('vendedor_id', CR.vend);
    if (CR.meus) p.set('meus', '1');
    const L = await api('GET', '/api/leads?' + p);
    CR.leads = L;
    const q = CR.q.toLowerCase();
    const vis = L.filter((l) => !q || [l.nome, l.telefone, l.email, l.veiculo?.titulo, l.veiculo?.placa, l.interesse].join(' ').toLowerCase().includes(q));
    const col = ([k, label]) => {
      const ls = vis.filter((l) => l.etapa === k);
      if (k === 'arquivado') return `<div class="kcol karq" data-col="arquivado" title="Arraste um lead para cá para arquivar. Clique para ver os arquivados."><button class="karqbtn" type="button" id="crArq"><span aria-hidden="true">🗄</span><b>Arquivado</b><em>${M.resumo?.arquivados ?? ''}</em></button></div>`;
      return `<div class="kcol" data-col="${k}"><div class="kcol-h"><b>${label}</b><span>${ls.length}</span></div><div class="kcol-b">${ls.map(card).join('') || '<p class="sub kvazio">—</p>'}</div></div>`;
    };
    const card = (l) => `<div class="kcard ${l.atrasado ? 'late' : ''}" draggable="true" data-lead="${l.id}" data-drag="${l.id}">
        <div class="kc-top"><b><span>${esc(l.nome || l.telefone || l.email || 'Sem nome')}</span>${l.telefone ? `<a class="wa-ic" data-noopen data-wal="${l.id}" href="${esc(waLead(l, l.veiculo?.titulo))}" target="_blank" rel="noopener" title="Abrir conversa no WhatsApp">${WA_SVG}</a>` : ''}</b><span class="sub">${quandoCurto(l.ultimo_contato || l.created_at)}</span></div>
        ${l.veiculo ? `<div class="kc-v" title="${esc(l.veiculo.titulo)}">${l.veiculo.foto ? `<img src="${esc(l.veiculo.foto)}" alt="">` : ''}<span>${esc(l.veiculo.titulo)}${l.veiculo.status === 'vendido' ? ' <span class="pill p-muted">vendido</span>' : ''}</span></div>` : l.interesse ? `<div class="sub">${esc(l.interesse)}</div>` : ''}
        <div class="kc-tags"><span class="pill p-info">${esc(l.origem_label)}</span>${l.temperatura ? `<span title="${esc(l.temperatura_label)}">${tempIco[l.temperatura] || ''}</span>` : ''}${l.precisa_humano ? '<span class="pill p-warn">pediu atendente</span>' : ''}${l.atrasado ? `<span class="pill p-bad">sem resposta ${quandoCurto(l.created_at)}</span>` : ''}
          ${l.proxima_visita ? `<span class="pill ${String(l.proxima_visita).slice(0, 10) === hojeBr() ? 'p-hoje' : 'p-ok'}" title="Visita marcada (o lead pode estar em qualquer etapa)">📅 ${String(l.proxima_visita).slice(0, 10) === hojeBr() ? `hoje ${String(l.proxima_visita).slice(11, 16)}` : dh(l.proxima_visita)}</span>` : ''}${l.proxima_tarefa ? `<span class="pill p-muted">✓ ${dh(l.proxima_tarefa)}</span>` : ''}</div>
        <div class="kc-foot"><span class="sub" title="Vendedor">👤 ${esc(l.vendedor_nome || 'sem vendedor')}</span><span class="sub kc-t2">${quandoCurto(l.ultimo_contato || l.created_at)}</span></div></div>`;
    return `<div class="crbar">
        <input id="crQ" placeholder="Buscar nome, telefone, carro…" value="${esc(CR.q)}">
        <select id="crO"><option value="">Todas as origens</option>${Object.entries(M.origens).map(([k, l]) => `<option value="${k}" ${k === CR.origem ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>
        ${can('gestao') ? `<select id="crV"><option value="">Todos os vendedores</option>${M.usuarios.map((u) => `<option value="${u.id}" ${String(u.id) === String(CR.vend) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>
        <label class="chip"><input type="checkbox" id="crM" ${CR.meus ? 'checked' : ''}> Só os meus</label>` : ''}
      </div>
      ${(() => {
        const hj = vis.filter((l) => l.proxima_visita && String(l.proxima_visita).slice(0, 10) === hojeBr()).sort((a, b) => String(a.proxima_visita).localeCompare(String(b.proxima_visita)));
        return hj.length ? `<div class="crhoje"><b>📅 Visitas de hoje</b>${hj.map((l) => `<button class="chip" type="button" data-lead="${l.id}" title="Abrir o lead">${String(l.proxima_visita).slice(11, 16)} · ${esc(l.nome || l.telefone || 'Lead')} <span class="sub">${esc((M.etapas.find(([k]) => k === l.etapa) || [])[1] || '')}</span></button>`).join('')}</div>` : '';
      })()}
      <p class="note" style="margin:6px 0">Arraste o card para mudar de etapa. Clique para abrir o lead. Vendidos e perdidos aparecem por 60 dias.</p>
      <div class="kanban" style="--cols:repeat(${M.etapas.length - 1},minmax(0,1fr)) 74px">${M.etapas.map(col).join('')}</div>`;
  }
  function crFunilBind() {
    const q = $('#crQ');
    if (q) q.oninput = () => { CR.q = q.value; clearTimeout(CR.tq); CR.tq = setTimeout(async () => { await X.render(); const i = $('#crQ'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350); };
    if ($('#crO')) $('#crO').onchange = () => { CR.origem = $('#crO').value; X.render(); };
    if ($('#crArq')) $('#crArq').onclick = () => arquivadosModal();
    if ($('#crV')) $('#crV').onchange = () => { CR.vend = $('#crV').value; X.render(); };
    if ($('#crM')) $('#crM').onchange = () => { CR.meus = $('#crM').checked; X.render(); };
    $$('[data-wal]').forEach((a) => { a.addEventListener('click', () => { api('POST', `/api/leads/${a.dataset.wal}/notes`, { tipo: 'whatsapp' }).catch(() => {}); }); });
    $$('[data-drag]').forEach((c) => { c.ondragstart = (e) => { e.dataTransfer.setData('text/plain', c.dataset.drag); c.classList.add('dragging'); }; c.ondragend = () => c.classList.remove('dragging'); });
    $$('[data-col]').forEach((col) => {
      col.ondragover = (e) => { e.preventDefault(); col.classList.add('over'); };
      col.ondragleave = () => col.classList.remove('over');
      col.ondrop = async (e) => {
        e.preventDefault(); col.classList.remove('over');
        const id = Number(e.dataTransfer.getData('text/plain')); const etapa = col.dataset.col;
        const l = CR.leads.find((x) => x.id === id); if (!l || l.etapa === etapa) return;
        if (etapa === 'perdido') return perdidoModal(id);
        if (etapa === 'arquivado') { try { await api('PUT', `/api/leads/${id}`, { etapa }); toast(`${l.nome || 'Lead'} arquivado`); await crMeta(true); X.render(); } catch (err) { toast(err.message); } return; }
        if (etapa === 'visita') return visitaModal({ lead_id: id, vehicle_id: l.vehicle_id });
        try { await api('PUT', `/api/leads/${id}`, { etapa }); X.render(); } catch (err) { toast(err.message); }
      };
    });
  }

  // Arquivados: não aparecem no funil; abrem numa lista ao clicar no ícone.
  async function arquivadosModal() {
    const L = await api('GET', '/api/leads?arquivados=1');
    modal(`<h3>🗄 Leads arquivados (${L.length})</h3>
      ${L.length ? `<div class="rglist">${L.map((l) => `<div class="rgrow"><span><button class="vlink" type="button" data-arqopen="${l.id}">${esc(l.nome || l.telefone || 'Lead')}</button><br><span class="sub">${[l.veiculo?.titulo || l.interesse || '', l.vendedor_nome || '', `arquivado em ${fmtDate(l.etapa_em || l.updated_at)}`].filter(Boolean).map(esc).join(' · ')}</span></span><span></span><button class="btn sm" type="button" data-arqback="${l.id}">Voltar para o funil</button></div>`).join('')}</div>` : '<p class="sub">Nenhum lead arquivado. Arraste um card para o ícone 🗄 para arquivar.</p>'}
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button></div>`, true);
    $$('[data-arqopen]').forEach((b) => { b.onclick = () => { closeModal(); leadModal(Number(b.dataset.arqopen)); }; });
    $$('[data-arqback]').forEach((b) => { b.onclick = async () => { await api('PUT', `/api/leads/${b.dataset.arqback}`, { etapa: 'atendimento' }); toast('Lead voltou para Em atendimento'); await crMeta(true); X.render(); arquivadosModal(); }; });
  }

  function perdidoModal(id, after) {
    const M = CR.meta;
    modal(`<h3>Marcar como perdido</h3><p>Qual o motivo? Isso alimenta o relatório de perdas.</p>
      <div class="chips">${M.motivos.map((m, i) => `<label class="chip"><input type="radio" name="mp" value="${esc(m)}" ${i === 0 ? 'checked' : ''}> ${esc(m)}</label>`).join('')}</div>
      <div class="f" style="margin-top:8px"><label for="mp-o">Detalhe (opcional)</label><input id="mp-o" maxlength="150"></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn danger" id="mp-ok" type="button">Marcar perdido</button></div>`);
    $('#mp-ok').onclick = async () => {
      const m = $('input[name="mp"]:checked').value + ($('#mp-o').value.trim() ? ` — ${$('#mp-o').value.trim()}` : '');
      try { await api('PUT', `/api/leads/${id}`, { etapa: 'perdido', motivo_perda: m }); closeModal(); toast('Lead marcado como perdido'); if (after) after(); else X.render(); } catch (e) { toast(e.message); }
    };
  }

  /* ---- Novo lead ---- */
  async function novoLeadModal(pre = {}) {
    const M = await crMeta();
    const veics = S.vehicles.filter((v) => v.status !== 'vendido');
    modal(`<h3>Novo lead</h3>
      <div class="fields">
        <div class="f w3"><label for="nl-n">Nome</label><input id="nl-n" value="${esc(pre.nome || '')}"></div>
        <div class="f w3"><label for="nl-t">WhatsApp / telefone</label><input id="nl-t" inputmode="tel" value="${esc(pre.telefone || '')}" placeholder="(44) 99999-0000"></div>
        <div class="f w3"><label for="nl-o">Origem</label><select id="nl-o">${Object.entries(M.origens).filter(([k]) => !['bot', 'qr', 'vitrine'].includes(k)).map(([k, l]) => `<option value="${k}" ${k === (pre.origem || 'whatsapp') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div>
        <div class="f w3"><label for="nl-v">Carro de interesse</label><select id="nl-v"><option value="">— nenhum específico —</option>${veics.map((v) => `<option value="${v.id}" ${v.id === pre.vehicle_id ? 'selected' : ''}>${esc(v.marca)} ${esc(v.modelo)} ${esc(v.ano_modelo || '')}${v.placa ? ' · ' + esc(v.placa) : ''}</option>`).join('')}</select></div>
        <div class="f w6"><label for="nl-i">O que procura / observações</label><input id="nl-i" placeholder="Ex.: SUV automático até R$ 90 mil, tem um Onix 2018 na troca"></div>
        <div class="f w2"><label for="nl-tp">Temperatura</label><select id="nl-tp">${Object.entries(M.temperaturas).map(([k, l]) => `<option value="${k}" ${k === 'morno' ? 'selected' : ''}>${tempIco[k]} ${l}</option>`).join('')}</select></div>
        ${can('gestao') ? `<div class="f w2"><label for="nl-vd">Vendedor</label><select id="nl-vd">${M.usuarios.map((u) => `<option value="${u.id}" ${u.id === S.me.user.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>` : ''}
      </div>
      <div class="err" id="nl-err" hidden></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="nl-ok" type="button">Criar lead</button></div>`, true);
    $('#nl-ok').onclick = async () => {
      try {
        const r = await api('POST', '/api/leads', { nome: $('#nl-n').value, telefone: $('#nl-t').value, origem: $('#nl-o').value, vehicle_id: $('#nl-v').value, interesse: $('#nl-i').value, temperatura: $('#nl-tp').value, vendedor_id: $('#nl-vd')?.value });
        toast(r.novo ? 'Lead criado' : 'Já havia um lead em aberto com esse telefone: o contato foi registrado nele');
        CR.tab = 'funil'; if (S.view !== 'crm') location.hash = 'crm'; else await X.render();
        leadModal(r.id);
      } catch (e) { $('#nl-err').textContent = e.message; $('#nl-err').hidden = false; }
    };
  }

  /* ---- Lead (detalhe) ---- */
  async function leadModal(id) {
    let D;
    try { D = await api('GET', `/api/leads/${id}`); } catch (e) { return toast(e.message); }
    const M = await crMeta();
    const l = D.lead; const v = D.veiculo;
    const veics = S.vehicles.filter((x) => x.status !== 'vendido' || x.id === l.vehicle_id);
    const ico = { criado: '✨', contato: '📩', nota: '📝', whatsapp: '💬', ligacao: '📞', email: '✉️', etapa: '➡️', vendedor: '👤', visita: '📅', tarefa: '✅', bot: '🤖', proposta: '💰' };
    modal(`<div class="ldh"><div><h3>${esc(l.nome || l.telefone || 'Lead')} ${tempIco[l.temperatura] || ''}</h3>
        <p class="sub">${esc(l.origem_label)}${l.origem_detalhe ? ' · ' + esc(l.origem_detalhe) : ''} · criado ${fmtDate(l.created_at)} · <b>${esc(l.etapa_label)}</b>${l.motivo_perda ? ` (${esc(l.motivo_perda)})` : ''}</p></div>
        <div class="btnrow">${l.telefone ? `<a class="btn sm primary" id="ld-wa" href="${esc(waLead(l, v?.titulo))}" target="_blank" rel="noopener">💬 WhatsApp</a><a class="btn sm" id="ld-tel" href="tel:${esc(l.telefone)}">📞 Ligar</a>` : ''}</div></div>
      ${l.precisa_humano ? '<div class="warnbox">O cliente pediu para falar com um atendente no assistente do site.</div>' : ''}
      ${l.atrasado ? `<div class="warnbox">Sem resposta há ${quandoCurto(l.created_at)}. Quanto mais rápido o primeiro contato, maior a chance de venda.</div>` : ''}
      <div class="ldgrid">
        <div>
          ${v ? `<div class="kc-v ld-v">${v.foto ? `<img src="/media/${esc(v.foto)}" alt="">` : ''}<span><button class="vlink" type="button" data-vp="${v.id}">${esc(v.titulo)}</button><br><span class="sub">${brl(v.preco)}${v.placa ? ' · ' + esc(v.placa) : ''}${v.status === 'vendido' ? ' · vendido' : ''}</span></span></div>` : ''}
          <div class="fields">
            <div class="f w3"><label for="ld-n">Nome</label><input id="ld-n" value="${esc(l.nome)}"></div>
            <div class="f w3"><label for="ld-t">Telefone</label><input id="ld-t" value="${esc(l.telefone)}" inputmode="tel"></div>
            <div class="f w3"><label for="ld-e">E-mail</label><input id="ld-e" value="${esc(l.email)}"></div>
            <div class="f w3"><label for="ld-et">Etapa</label><select id="ld-et">${M.etapas.map(([k, lb]) => `<option value="${k}" ${k === l.etapa ? 'selected' : ''}>${esc(lb)}</option>`).join('')}</select></div>
            <div class="f w6"><label for="ld-v">Carro de interesse</label><select id="ld-v"><option value="">— nenhum específico —</option>${veics.map((x) => `<option value="${x.id}" ${x.id === l.vehicle_id ? 'selected' : ''}>${esc(x.marca)} ${esc(x.modelo)} ${esc(x.ano_modelo || '')}${x.placa ? ' · ' + esc(x.placa) : ''}</option>`).join('')}</select></div>
            <div class="f w6"><label for="ld-i">O que procura</label><input id="ld-i" value="${esc(l.interesse)}"></div>
            <div class="f w2"><label for="ld-o">Orçamento (R$)</label><input id="ld-o" inputmode="numeric" value="${l.orcamento ? esc(l.orcamento.toLocaleString('pt-BR')) : ''}"></div>
            <div class="f w2"><label for="ld-pg">Pagamento</label><select id="ld-pg">${Object.entries(M.pagamentos).map(([k, lb]) => `<option value="${k}" ${k === (l.pagamento || '') ? 'selected' : ''}>${esc(lb)}</option>`).join('')}</select></div>
            <div class="f w2"><label for="ld-tp">Temperatura</label><select id="ld-tp">${Object.entries(M.temperaturas).map(([k, lb]) => `<option value="${k}" ${k === l.temperatura ? 'selected' : ''}>${tempIco[k]} ${lb}</option>`).join('')}</select></div>
            <div class="f w6"><label for="ld-tr">Carro na troca</label><input id="ld-tr" value="${esc(l.troca)}" placeholder="Modelo, ano, km, estado"></div>
            <div class="f w3"><label for="ld-or">Origem</label><select id="ld-or">${Object.entries(M.origens).map(([k, lb]) => `<option value="${k}" ${k === l.origem ? 'selected' : ''}>${esc(lb)}</option>`).join('')}</select></div>
            <div class="f w3"><label for="ld-vd">Vendedor</label><select id="ld-vd" ${can('gestao') ? '' : 'disabled'}><option value="">— sem vendedor —</option>${M.usuarios.map((u) => `<option value="${u.id}" ${u.id === l.vendedor_id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
            <div class="f w6"><label for="ld-ob">Observações</label><textarea id="ld-ob" rows="2">${esc(l.obs)}</textarea></div>
          </div>
          <div class="btnrow" style="margin-top:8px"><button class="btn primary" type="button" id="ld-save">Salvar</button><button class="btn" type="button" id="ld-vis">📅 Agendar visita</button><button class="btn" type="button" id="ld-tk">✓ Tarefa</button>${l.vehicle_id ? '<button class="btn" type="button" id="ld-ct">📄 Contrato</button>' : ''}${!['perdido', 'vendido'].includes(l.etapa) ? '<button class="btn ghost danger" type="button" id="ld-lost">Perdido</button>' : ''}</div>
        </div>
        <div>
          ${D.visitas.length ? `<h4>Visitas</h4>${D.visitas.map((x) => `<div class="rgrow"><span>${esc(x.tipo_label)} · <b>${dh(x.data_hora)}</b> <span class="sub">${esc(x.vendedor_nome || '')}</span></span><span class="pill ${x.status === 'realizada' ? 'p-ok' : x.status === 'faltou' || x.status === 'cancelada' ? 'p-bad' : 'p-info'}">${esc(x.status_label)}</span></div>`).join('')}` : ''}
          ${D.tarefas.length ? `<h4>Tarefas</h4>${D.tarefas.map((t) => `<label class="rgrow" style="cursor:pointer"><span><input type="checkbox" data-tkd="${t.id}" ${t.feita_em ? 'checked' : ''}> ${esc(t.titulo)}</span><span class="sub">${dh(t.vence_em)}</span></label>`).join('')}` : ''}
          <h4>Histórico</h4>
          <div class="ldnote"><select id="ln-t">${Object.entries(M.notas).map(([k, lb]) => `<option value="${k}">${lb}</option>`).join('')}</select><input id="ln-x" placeholder="Registrar contato, anotação, proposta…"><button class="btn sm" type="button" id="ln-ok">Adicionar</button></div>
          <div class="timeline ldtl">${D.eventos.map((e) => `<div>${ico[e.tipo] || '•'} ${esc(e.texto)} <span class="sub">${dhu(e.created_at)}${e.user_name ? ' · ' + esc(e.user_name) : ''}</span></div>`).join('')}</div>
          ${D.conversa.length || (D.wa_api && l.telefone) ? `<details style="margin-top:8px" ${D.whatsapp ? 'open' : ''}><summary><b>💬 Conversa ${D.whatsapp ? 'no WhatsApp' : 'com o assistente'} (${D.conversa.length})</b>${D.whatsapp ? ` <span class="pill ${D.whatsapp.pausado ? 'p-warn' : 'p-ok'}">${D.whatsapp.pausado ? 'assistente pausado' : 'assistente respondendo'}</span>` : ''}</summary>
            <div class="chatlog" id="ld-chat">${D.conversa.map((m) => `<div class="cm ${m.papel === 'user' ? 'u' : m.papel === 'loja' ? 'l' : 'b'}">${m.papel === 'loja' ? '<b>Loja: </b>' : m.papel === 'bot' ? '🤖 ' : ''}${esc(m.texto)}<span>${dhu(m.created_at)}</span></div>`).join('') || '<p class="sub">Sem mensagens ainda.</p>'}</div>
            ${D.wa_api && l.telefone ? `<div class="wabox"><textarea id="ld-wat" rows="1" placeholder="Responder pelo WhatsApp da loja (o assistente pausa nesta conversa)"></textarea><button class="btn sm primary" type="button" id="ld-was">Enviar</button></div>
              ${D.whatsapp ? `<button class="linkbtn" type="button" id="ld-wap">${D.whatsapp.pausado ? '▶ Devolver para o assistente' : '⏸ Pausar o assistente nesta conversa'}</button>` : ''}` : ''}
          </details>` : ''}
        </div>
      </div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button></div>`, true);
    const refresh = () => { if (S.view === 'crm') X.render(); };
    if ($('#ld-wa')) $('#ld-wa').addEventListener('click', () => api('POST', `/api/leads/${id}/notes`, { tipo: 'whatsapp' }).then(refresh).catch(() => {}));
    if ($('#ld-tel')) $('#ld-tel').addEventListener('click', () => api('POST', `/api/leads/${id}/notes`, { tipo: 'ligacao' }).then(refresh).catch(() => {}));
    if ($('#ld-chat')) $('#ld-chat').scrollTop = $('#ld-chat').scrollHeight;
    if ($('#ld-was')) $('#ld-was').onclick = async () => {
      const t = $('#ld-wat').value.trim(); if (!t) return;
      $('#ld-was').disabled = true;
      try { await api('POST', `/api/leads/${id}/wa`, { texto: t }); toast('Mensagem enviada pelo WhatsApp'); leadModal(id); refresh(); }
      catch (e) { toast(e.message, 8000); $('#ld-was').disabled = false; }
    };
    if ($('#ld-wap')) $('#ld-wap').onclick = async () => { await api('PUT', `/api/leads/${id}/wa-bot`, { pausar: !D.whatsapp.pausado }); leadModal(id); };
    $('#ld-save').onclick = async () => {
      const etapa = $('#ld-et').value;
      if (etapa === 'perdido' && l.etapa !== 'perdido') return perdidoModal(id, () => leadModal(id));
      try {
        await api('PUT', `/api/leads/${id}`, { nome: $('#ld-n').value, telefone: $('#ld-t').value, email: $('#ld-e').value, etapa, vehicle_id: $('#ld-v').value, interesse: $('#ld-i').value,
          orcamento: num($('#ld-o').value), pagamento: $('#ld-pg').value, temperatura: $('#ld-tp').value, troca: $('#ld-tr').value, origem: $('#ld-or').value, obs: $('#ld-ob').value,
          ...(can('gestao') ? { vendedor_id: $('#ld-vd').value } : {}) });
        toast('Lead salvo'); leadModal(id); refresh();
      } catch (e) { toast(e.message, 6000); }
    };
    $('#ld-vis').onclick = () => visitaModal({ lead_id: id, vehicle_id: l.vehicle_id, vendedor_id: l.vendedor_id, after: () => leadModal(id) });
    $('#ld-tk').onclick = () => tarefaModal({ lead_id: id, after: () => leadModal(id) });
    if ($('#ld-ct')) $('#ld-ct').onclick = () => X.contratoDoCarro(l.vehicle_id);
    if ($('#ld-lost')) $('#ld-lost').onclick = () => perdidoModal(id, () => { leadModal(id); refresh(); });
    $$('[data-tkd]').forEach((c) => { c.onchange = async () => { await api('PUT', `/api/crm/tasks/${c.dataset.tkd}`, { feita: c.checked }); leadModal(id); refresh(); }; });
    $('#ln-ok').onclick = async () => {
      try { await api('POST', `/api/leads/${id}/notes`, { tipo: $('#ln-t').value, texto: $('#ln-x').value }); leadModal(id); refresh(); } catch (e) { toast(e.message); }
    };
    $('#ln-x').onkeydown = (e) => { if (e.key === 'Enter') $('#ln-ok').click(); };
  }

  async function visitaModal({ lead_id, vehicle_id, vendedor_id, after } = {}) {
    const M = await crMeta();
    const amanha = new Date(Date.now() + 864e5); amanha.setHours(10, 0, 0, 0);
    const local = new Date(amanha.getTime() - amanha.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    modal(`<h3>Agendar visita</h3>
      <div class="fields">
        <div class="f w3"><label for="vs-d">Data e hora</label><input id="vs-d" type="datetime-local" value="${local}"></div>
        <div class="f w3"><label for="vs-t">Tipo</label><select id="vs-t">${Object.entries(M.visita_tipos).map(([k, lb]) => `<option value="${k}">${esc(lb)}</option>`).join('')}</select></div>
        <div class="f w3"><label for="vs-v">Carro</label><select id="vs-v"><option value="">—</option>${S.vehicles.filter((v) => v.status !== 'vendido').map((v) => `<option value="${v.id}" ${v.id === vehicle_id ? 'selected' : ''}>${esc(v.marca)} ${esc(v.modelo)} ${esc(v.ano_modelo || '')}</option>`).join('')}</select></div>
        <div class="f w3"><label for="vs-vd">Quem atende</label><select id="vs-vd">${M.usuarios.map((u) => `<option value="${u.id}" ${u.id === (vendedor_id || S.me.user.id) ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
        <div class="f w6"><label for="vs-o">Observação</label><input id="vs-o" maxlength="300"></div>
      </div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="vs-ok" type="button">Agendar</button></div>`);
    $('#vs-ok').onclick = async () => {
      try {
        await api('POST', '/api/crm/visits', { lead_id, data_hora: $('#vs-d').value, tipo: $('#vs-t').value, vehicle_id: $('#vs-v').value, vendedor_id: $('#vs-vd').value, obs: $('#vs-o').value });
        toast('Visita agendada'); closeModal(); if (after) after(); if (S.view === 'crm') X.render();
      } catch (e) { toast(e.message); }
    };
  }

  async function tarefaModal({ lead_id, after } = {}) {
    const M = await crMeta();
    modal(`<h3>Nova tarefa</h3>
      <div class="chips">${['Retornar contato', 'Enviar fotos / vídeo', 'Mandar simulação', 'Avaliar a troca', 'Confirmar visita'].map((t) => `<button class="chip" type="button" data-tsug="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <div class="fields" style="margin-top:8px">
        <div class="f w6"><label for="tk-t">Tarefa</label><input id="tk-t" maxlength="200"></div>
        <div class="f w3"><label for="tk-d">Até</label><input id="tk-d" type="datetime-local" value="${new Date(Date.now() + 864e5 - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)}"></div>
        ${can('gestao') ? `<div class="f w3"><label for="tk-v">Responsável</label><select id="tk-v">${M.usuarios.map((u) => `<option value="${u.id}" ${u.id === S.me.user.id ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>` : ''}
      </div>
      <div class="modal-foot"><button class="btn" data-close type="button">Cancelar</button><button class="btn primary" id="tk-ok" type="button">Criar</button></div>`);
    $$('[data-tsug]').forEach((b) => { b.onclick = () => { $('#tk-t').value = b.dataset.tsug; }; });
    $('#tk-ok').onclick = async () => {
      try { await api('POST', '/api/crm/tasks', { lead_id, titulo: $('#tk-t').value, vence_em: $('#tk-d').value, vendedor_id: $('#tk-v')?.value }); toast('Tarefa criada'); closeModal(); if (after) after(); if (S.view === 'crm') X.render(); }
      catch (e) { toast(e.message); }
    };
  }

  /* ---- Agenda ---- */
  async function crAgenda(M) {
    const xs = await api('GET', '/api/crm/visits' + (CR.meus ? '?meus=1' : ''));
    CR.visitas = xs;
    const hoje = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const dias = {};
    for (const x of xs) (dias[x.data_hora.slice(0, 10)] = dias[x.data_hora.slice(0, 10)] || []).push(x);
    const nomeDia = (d) => { const dt = new Date(d + 'T12:00:00'); return `${dt.toLocaleDateString('pt-BR', { weekday: 'long' })}, ${dt.toLocaleDateString('pt-BR')}${d === hoje ? ' · hoje' : ''}`; };
    const linhas = Object.keys(dias).sort().map((d) => `<div class="agd ${d < hoje ? 'past' : ''}"><h4>${nomeDia(d)}</h4>${dias[d].map((x) => `<div class="agrow">
        <b class="mono">${x.data_hora.slice(11, 16)}</b>
        <span>${x.lead_id ? `<button class="vlink" type="button" data-lead="${x.lead_id}">${esc(x.lead_nome || x.lead_tel || 'Lead')}</button>` : esc(x.obs || 'Visita')} <span class="sub">${esc(x.tipo_label)}${x.veiculo ? ' · ' + esc(x.veiculo) : ''} · ${esc(x.vendedor_nome || '')}</span></span>
        <span class="pill ${x.status === 'realizada' ? 'p-ok' : ['faltou', 'cancelada'].includes(x.status) ? 'p-bad' : x.status === 'confirmada' ? 'p-info' : 'p-muted'}">${esc(x.status_label)}</span>
        <span class="btnrow" style="gap:4px">${x.lead_tel && ['agendada', 'confirmada'].includes(x.status) ? `<a class="btn sm" href="${esc(waVisita(x))}" target="_blank" rel="noopener">💬 Confirmar</a>` : ''}
          <button class="btn sm ghost danger" type="button" data-vdel="${x.id}" title="Excluir agendamento">🗑</button>
          <select data-vst="${x.id}" class="sm">${Object.entries(M.visita_status).map(([k, lb]) => `<option value="${k}" ${k === x.status ? 'selected' : ''}>${esc(lb)}</option>`).join('')}</select></span></div>`).join('')}</div>`).join('');
    return `<div class="btnrow" style="margin-bottom:10px"><button class="btn" type="button" id="agNova">+ Agendar visita</button>${can('gestao') ? `<label class="chip"><input type="checkbox" id="crM2" ${CR.meus ? 'checked' : ''}> Só as minhas</label>` : ''}</div>
      ${linhas || '<p class="sub">Nenhuma visita nos últimos 7 e próximos 30 dias. Agende pelo lead ou pelo botão acima.</p>'}`;
  }
  function crAgendaBind() {
    if ($('#agNova')) $('#agNova').onclick = () => visitaModal({});
    if ($('#crM2')) $('#crM2').onchange = () => { CR.meus = $('#crM2').checked; X.render(); };
    $$('[data-vdel]').forEach((b) => { b.onclick = () => confirmBox('Excluir este agendamento?', 'Ele sai da agenda e fica registrado no histórico do lead. Para manter o registro de que o cliente não veio, use "Não compareceu".', 'Excluir', async () => { await api('DELETE', `/api/crm/visits/${b.dataset.vdel}`); toast('Agendamento excluído'); setTimeout(() => X.render(), 0); }, true); });
    $$('[data-vst]').forEach((s) => { s.onchange = async () => { try { await api('PUT', `/api/crm/visits/${s.dataset.vst}`, { status: s.value }); toast('Visita atualizada'); X.render(); } catch (e) { toast(e.message); } }; });
  }

  /* ---- Tarefas ---- */
  async function crTarefas() {
    const ts = await api('GET', '/api/crm/tasks' + (CR.meus ? '?meus=1' : ''));
    const hoje = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const grupos = [['Atrasadas', ts.filter((t) => !t.feita_em && t.vence_em.slice(0, 10) < hoje)], ['Hoje', ts.filter((t) => !t.feita_em && t.vence_em.slice(0, 10) === hoje)], ['Próximas', ts.filter((t) => !t.feita_em && t.vence_em.slice(0, 10) > hoje)], ['Concluídas (2 dias)', ts.filter((t) => t.feita_em)]];
    return `<div class="btnrow" style="margin-bottom:10px"><button class="btn" type="button" id="tkNova">+ Nova tarefa</button>${can('gestao') ? `<label class="chip"><input type="checkbox" id="crM3" ${CR.meus ? 'checked' : ''}> Só as minhas</label>` : ''}</div>
      ${grupos.filter(([, g]) => g.length).map(([n, g]) => `<h4>${n} (${g.length})</h4><div class="rglist">${g.map((t) => `<label class="rgrow" style="cursor:pointer"><span><input type="checkbox" data-tkd="${t.id}" ${t.feita_em ? 'checked' : ''}> ${esc(t.titulo)}${t.lead_id ? ` · <button class="vlink" type="button" data-lead="${t.lead_id}">${esc(t.lead_nome || t.lead_tel || 'lead')}</button>` : ''}</span><span class="sub">${dh(t.vence_em)} · ${esc(t.vendedor_nome || '')}</span><span></span></label>`).join('')}</div>`).join('') || '<p class="sub">Nenhuma tarefa. Crie tarefas de retorno dentro de cada lead.</p>'}`;
  }
  function crTarefasBind() {
    if ($('#tkNova')) $('#tkNova').onclick = () => tarefaModal({});
    if ($('#crM3')) $('#crM3').onchange = () => { CR.meus = $('#crM3').checked; X.render(); };
    $$('[data-tkd]').forEach((c) => { c.onchange = async () => { await api('PUT', `/api/crm/tasks/${c.dataset.tkd}`, { feita: c.checked }); X.render(); }; });
  }

  /* ---- Relatório ---- */
  async function crRelatorio() {
    const from = CR.from || new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    const to = CR.to || today();
    const R = await api('GET', `/api/crm/stats?from=${from}&to=${to}`);
    const k = R.kpis;
    const t = (l, v, sub) => `<div class="pt" style="cursor:default"><span>${l}</span><b>${v}</b>${sub ? `<em>${sub}</em>` : ''}</div>`;
    const min = (m) => (m === null || m === undefined ? '—' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`);
    const tab = (titulo, rows) => `<h4>${titulo}</h4><div class="table-wrap"><table class="tbl compact"><thead><tr><th></th><th class="r">Leads</th><th class="r">Visitaram</th><th class="r">Vendas</th><th class="r">Conversão</th><th class="r">Perdidos</th><th class="r">1ª resposta</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td><b>${esc(r.nome)}</b></td><td class="r">${r.leads}</td><td class="r">${r.visitas}</td><td class="r">${r.vendidos}</td><td class="r">${String(r.conversao).replace('.', ',')}%</td><td class="r">${r.perdidos}</td><td class="r">${min(r.resposta_min)}</td></tr>`).join('') || '<tr><td colspan="7" class="sub">Sem leads no período.</td></tr>'}</tbody></table></div>`;
    return `<div class="btnrow" style="margin-bottom:10px"><label class="sub">De <input type="date" id="rlF" value="${from}"></label><label class="sub">até <input type="date" id="rlT" value="${to}"></label></div>
      <div class="pgrid">${t('Leads', k.leads, `${k.abertos} em aberto`)}${t('Vendas', k.vendidos, k.leads ? `${String(Math.round((k.vendidos / k.leads) * 1000) / 10).replace('.', ',')}% de conversão` : '')}${t('1ª resposta (média)', min(k.resposta_min), `${k.sem_resposta} sem resposta agora`)}${t('Visitas', `${k.visitas_realizadas}/${k.visitas_agendadas}`, `${k.faltas} não compareceram`)}${t('Perdidos', k.perdidos, '')}</div>
      ${tab('Por origem', R.origens)}${tab('Por vendedor', R.vendedores)}
      ${R.motivos.length ? `<h4>Motivos de perda</h4><div class="rglist">${R.motivos.map((m) => `<div class="rgrow"><span>${esc(m.motivo)}</span><b>${m.n}</b><span></span></div>`).join('')}</div>` : ''}`;
  }
  function crRelBind() {
    const go = () => { CR.from = $('#rlF').value; CR.to = $('#rlT').value; X.render(); };
    if ($('#rlF')) { $('#rlF').onchange = go; $('#rlT').onchange = go; }
  }

  /* ---- Configurar ---- */
  function crConfig(M) {
    const c = M.config;
    const vitrine = S.me.vitrine_url;
    return `<div class="panel"><h2>Distribuição de leads</h2>
        <label class="check"><input type="radio" name="cf-d" value="rodizio" ${c.distribuicao === 'rodizio' ? 'checked' : ''}><div><b>Rodízio automático</b><span>Cada lead novo vai para o próximo vendedor da lista.</span></div></label>
        <label class="check"><input type="radio" name="cf-d" value="manual" ${c.distribuicao === 'manual' ? 'checked' : ''}><div><b>Manual</b><span>Leads chegam sem vendedor; quem atender primeiro assume (ou o gestor repassa).</span></div></label>
        <h4>Participam do rodízio</h4><p class="sub">Nenhum marcado = todos que podem vender.</p>
        <div class="chips">${M.usuarios.map((u) => `<label class="chip"><input type="checkbox" data-cfv="${u.id}" ${c.vendedores.includes(u.id) ? 'checked' : ''}> ${esc(u.name)}</label>`).join('')}</div>
        <div class="fields" style="margin-top:10px">
          <div class="f w2"><label for="cf-sla">Alerta de "sem resposta" após (min)</label><input id="cf-sla" inputmode="numeric" value="${c.sla_min}"></div>
          <div class="f w6"><label for="cf-h">Horário de atendimento e visitas</label><input id="cf-h" value="${esc(c.horarios || '')}"></div>
        </div>
        <div class="form-foot"><button class="btn primary" type="button" id="cf-save">Salvar</button></div></div>
      <div class="panel"><h2>De onde vêm os leads</h2>
        <div class="rglist">
          <div class="rgrow"><span><b>Site da loja</b><br><span class="sub">Formulário "Tenho interesse" na vitrine e em cada carro.</span></span><a class="btn sm" href="${esc(vitrine)}" target="_blank" rel="noopener">Abrir vitrine</a><span></span></div>
          <div class="rgrow"><span><b>QR code no carro</b><br><span class="sub">A folha A4 do carro leva para a página dele; quem pede contato entra como "QR code no carro".</span></span><span></span><span></span></div>
          <div class="rgrow"><span><b>Assistente do site (IA)</b><br><span class="sub">Conversa com o visitante, pega nome e WhatsApp e agenda visita.</span></span><button class="btn sm" type="button" data-crt="assistente">Configurar</button><span></span></div>
          <div class="rgrow"><span><b>Portais (Webmotors, OLX, iCarros…)</b><br><span class="sub">Lê os e-mails de lead dos portais e cria o lead sozinho.</span></span><button class="btn sm" type="button" data-crt="portais">Configurar</button><span></span></div>
          <div class="rgrow"><span><b>Cadastro manual</b><br><span class="sub">WhatsApp, telefone, visita na loja, Marketplace, indicação: use "+ Novo lead".</span></span><span></span><span></span></div>
        </div></div>`;
  }
  function crConfigBind() {
    if (!$('#cf-save')) return;
    $('#cf-save').onclick = async () => {
      try {
        await api('PUT', '/api/crm/config', { distribuicao: $('input[name="cf-d"]:checked').value, vendedores: $$('[data-cfv]').filter((x) => x.checked).map((x) => Number(x.dataset.cfv)), sla_min: $('#cf-sla').value, horarios: $('#cf-h').value });
        toast('Configuração do CRM salva'); CR.meta = null; X.render();
      } catch (e) { toast(e.message); }
    };
  }

  /* ---- Assistente com IA no site (v2.10) ---- */
  async function crAssistente() {
    const B = await api('GET', '/api/crm/bot');
    CR.bot = B;
    const ok = can('config');
    const dis = ok ? '' : 'disabled';
    const exemplo = 'Ex.:\n- Aceitamos carro na troca (avaliação presencial).\n- Financiamos com os principais bancos; entrada a partir de 20%.\n- Todos os carros têm laudo cautelar aprovado.\n- Garantia de 3 meses para motor e câmbio.\n- Não fazemos entrega em outras cidades.';
    return `<div class="botwrap">
      <div class="stack">
        <div class="panel"><h2>Assistente de vendas no site</h2>
          <p class="lead">Atende na hora, 24h, quem entra na vitrine ou na página de um carro: tira dúvidas sobre o estoque, manda fotos, pergunta sobre troca e pagamento, pega nome e WhatsApp, agenda a visita e passa para um vendedor. Cada conversa com telefone vira lead no CRM (origem "Assistente do site").</p>
          ${B.ia ? '<div class="okbox">IA ativa (Google Gemini).</div>' : `<div class="warnbox">A IA ainda não está ligada: o assistente funciona no modo roteiro (pede nome e WhatsApp e avisa a equipe). ${S.me.user.is_admin ? '<a class="btn sm" href="#config" id="bt-cfgia">Configurar a IA agora</a> (leva 2 minutos, plano gratuito do Google).' : 'Peça ao administrador do sistema para configurar em Configurações &gt; Sistema &gt; Inteligência artificial.'}</div>`}
          <div class="pchips" style="margin:10px 0"><span><b>${B.conversas_7d}</b> conversas em 7 dias</span><span><b>${B.leads_7d}</b> leads gerados</span></div>
          <label class="check"><input type="checkbox" id="bt-on" ${B.ativo ? 'checked' : ''} ${dis}><div><b>Mostrar o assistente no site da loja</b><span>Botão "Fale com a gente" na vitrine e "Dúvidas sobre este carro?" em cada carro.</span></div></label>
          <div class="fields" style="margin-top:10px">
            <div class="f w2"><label for="bt-n">Nome do assistente</label><input id="bt-n" value="${esc(B.nome)}" maxlength="40" ${dis}></div>
            <div class="f w4"><label for="bt-bv">Mensagem de boas-vindas (opcional)</label><input id="bt-bv" value="${esc(B.boas_vindas)}" maxlength="400" placeholder="Em branco = automática, citando o carro da página" ${dis}></div>
            <div class="f w6"><label for="bt-i">Informações e regras da loja para o assistente</label><textarea id="bt-i" rows="7" placeholder="${esc(exemplo)}" ${dis}>${esc(B.instrucoes)}</textarea><span class="hint">O assistente só afirma o que estiver aqui ou no cadastro dos carros. Horário e endereço vêm de Configurações e do CRM.</span></div>
            <label class="f w6" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="bt-p" ${B.mostrar_preco ? 'checked' : ''} style="width:auto" ${dis}> Informar os preços do anúncio na conversa</label>
          </div>
          ${ok ? '<div class="form-foot"><button class="btn primary" type="button" id="bt-save">Salvar</button></div>' : ''}
        </div>
        <div class="panel"><h2>Conversas recentes</h2>
          ${B.conversas.length ? `<div class="rglist">${B.conversas.map((c) => `<div class="rgrow"><span><button class="vlink" type="button" data-cv="${esc(c.id)}">${esc(c.lead_nome || c.dados.nome || 'Visitante')}</button> <span class="sub">${c.msgs} msg · ${c.marca ? esc(c.marca + ' ' + c.modelo) + ' · ' : ''}${dhu(c.updated_at)}</span></span>${c.lead_id ? `<button class="btn sm" type="button" data-lead="${c.lead_id}">Abrir lead</button>` : '<span class="sub">sem contato</span>'}<span></span></div>`).join('')}</div>` : '<p class="sub">Nenhuma conversa ainda.</p>'}
        </div>
      </div>
      <div class="panel botteste"><h2>Testar o assistente</h2><p class="sub">Converse como se fosse um cliente. No teste nada é salvo no CRM.</p>
        <select id="bt-v"><option value="">Cliente na vitrine (sem carro)</option>${S.vehicles.filter((v) => ['pronto', 'publicado'].includes(v.status)).map((v) => `<option value="${v.id}">Na página do ${esc(v.marca)} ${esc(v.modelo)} ${esc(v.ano_modelo || '')}</option>`).join('')}</select>
        <div class="chatlog" id="bt-log"></div>
        <div class="ldnote" style="margin-top:8px"><input id="bt-x" placeholder="Escreva como cliente…"><button class="btn sm primary" type="button" id="bt-send">Enviar</button><button class="btn sm" type="button" id="bt-reset" title="Começar outra conversa">↺</button></div>
        <p class="sub" id="bt-acoes"></p>
      </div></div>`;
  }
  function crAssistenteBind() {
    if ($('#bt-save')) $('#bt-save').onclick = async () => {
      try { await api('PUT', '/api/crm/bot', { ativo: $('#bt-on').checked, nome: $('#bt-n').value, boas_vindas: $('#bt-bv').value, instrucoes: $('#bt-i').value, mostrar_preco: $('#bt-p').checked }); toast('Assistente salvo'); X.render(); }
      catch (e) { toast(e.message); }
    };
    $$('[data-cv]').forEach((b) => { b.onclick = () => conversaModal(b.dataset.cv); });
    if ($('#bt-cfgia')) $('#bt-cfgia').addEventListener('click', () => { CFG.tab = 'sistema'; });
    let sid = '';
    const log = $('#bt-log');
    const add = (m) => {
      const d = document.createElement('div'); d.className = `cm ${m.papel === 'user' ? 'u' : 'b'}`; d.textContent = m.texto; log.appendChild(d);
      for (const v of m.veiculos || []) { const c = document.createElement('div'); c.className = 'cm b'; c.innerHTML = `${v.fotos?.[0] ? `<img src="${esc(v.fotos[0])}" alt="" style="width:100%;border-radius:6px">` : ''}<b>${esc(v.titulo)}</b> ${esc(v.ano)} · ${brl(v.preco)}${v.fotos?.length > 1 ? ` · ${v.fotos.length} fotos` : ''}`; log.appendChild(c); }
      log.scrollTop = log.scrollHeight;
    };
    const ACOES = { lead: '✅ viraria lead no CRM', visita: '📅 agendaria a visita', humano: '🙋 chamaria um vendedor' };
    const enviar = async (texto) => {
      if (texto) add({ papel: 'user', texto });
      try {
        const r = await api('POST', '/api/crm/bot/test', { sid, texto, vehicle_id: $('#bt-v').value });
        sid = r.sid; r.mensagens.forEach(add);
        if (r.acoes?.length) $('#bt-acoes').textContent = 'Nesta conversa o assistente ' + r.acoes.map((a) => ACOES[a]).join(', ') + '.';
        if (r.via === 'roteiro' && texto) $('#bt-acoes').textContent += ' (modo roteiro, sem IA)';
      } catch (e) { add({ papel: 'bot', texto: e.message }); }
    };
    const reset = () => { sid = ''; log.innerHTML = ''; $('#bt-acoes').textContent = ''; enviar(''); };
    $('#bt-send').onclick = () => { const t = $('#bt-x').value.trim(); if (!t) return; $('#bt-x').value = ''; enviar(t); };
    $('#bt-x').onkeydown = (e) => { if (e.key === 'Enter') $('#bt-send').click(); };
    $('#bt-reset').onclick = reset; $('#bt-v').onchange = reset;
    reset();
  }
  async function conversaModal(sid) {
    let D; try { D = await api('GET', `/api/crm/bot/conversas/${sid}`); } catch (e) { return toast(e.message); }
    modal(`<h3>Conversa no site</h3><div class="chatlog" style="max-height:60vh">${D.mensagens.map((m) => `<div class="cm ${m.papel === 'user' ? 'u' : 'b'}">${esc(m.texto)}<span>${dhu(m.created_at)}</span></div>`).join('')}</div>
      <div class="modal-foot">${D.sessao.lead_id ? `<button class="btn" type="button" id="cv-l">Abrir lead</button>` : ''}<button class="btn primary" data-close type="button">Fechar</button></div>`, true);
    if ($('#cv-l')) $('#cv-l').onclick = () => leadModal(D.sessao.lead_id);
  }

  /* ---- Leads dos portais por e-mail (v2.10) ---- */
  async function crPortais() {
    const E = can('config') ? await api('GET', '/api/crm/email') : null;
    const im = E?.imap || {};
    return `<div class="botwrap">
      <div class="stack">
        ${E ? `<div class="panel"><h2>Ler os e-mails dos portais automaticamente</h2>
          <p class="lead">Webmotors, OLX, iCarros, Mobiauto, Mercado Livre e NaPista mandam um e-mail para cada interessado. Conecte a caixa que recebe esses e-mails e o GiroAuto cria o lead no CRM sozinho, a cada 3 minutos, já com o carro do anúncio.</p>
          <details class="ktsec"><summary><b>Como fazer com Gmail</b></summary><ol class="sub" style="margin:8px 0 0 18px">
            <li>Ative a verificação em duas etapas na conta Google que recebe os leads.</li>
            <li>Abra <a class="link" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener">Senhas de app</a>, crie uma chamada "GiroAuto" e copie a senha de 16 letras.</li>
            <li>Cole aqui o e-mail e essa senha (não use a senha normal do Gmail).</li>
            <li>Dica: nos portais, cadastre esse e-mail para receber os leads (ou crie um filtro que encaminhe para ele).</li></ol></details>
          <div class="fields" style="margin-top:10px">
            <div class="f w3"><label for="em-u">E-mail</label><input id="em-u" value="${esc(im.user)}" placeholder="leads.loja@gmail.com" autocomplete="off"></div>
            <div class="f w3"><label for="em-p">Senha de app</label><input id="em-p" type="password" placeholder="${im.tem_senha ? '•••••••• (salva)' : 'xxxx xxxx xxxx xxxx'}" autocomplete="new-password"></div>
            <div class="f w3"><label for="em-h">Servidor IMAP</label><input id="em-h" value="${esc(im.host)}" placeholder="imap.gmail.com (preenche sozinho no Gmail/Outlook)"></div>
            <div class="f w1"><label for="em-port">Porta</label><input id="em-port" value="${esc(im.port || 993)}" inputmode="numeric"></div>
            <label class="f w6" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="em-on" ${im.ativo ? 'checked' : ''} style="width:auto"> Ler automaticamente</label>
            <label class="f w6" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="em-all" ${im.todos ? 'checked' : ''} style="width:auto"> Ler todos os e-mails da caixa (não só dos portais conhecidos)</label>
          </div>
          ${im.erro ? `<div class="err">${esc(im.erro)}</div>` : im.ultimo_check ? `<p class="sub">Última leitura: ${fmtDate(im.ultimo_check)} ${new Date(im.ultimo_check).toLocaleTimeString('pt-BR').slice(0, 5)}</p>` : ''}
          <div class="form-foot"><button class="btn" type="button" id="em-test">Testar conexão</button><button class="btn" type="button" id="em-now">Ler agora</button>${im.tem_senha ? '<button class="btn ghost danger" type="button" id="em-rm">Desconectar</button>' : ''}<button class="btn primary" type="button" id="em-save">Salvar</button></div></div>
        <div class="panel"><h2>Ou encaminhe para um endereço</h2><p class="lead">Se você usa um serviço de e-mail com webhook (Cloudflare Email Routing, Mailgun, Postmark, SendGrid, Zapier/Make), aponte as mensagens para este endereço:</p>
          <div class="copyrow"><input readonly value="${esc(E.webhook_url)}" id="em-wh"><button class="btn sm" type="button" id="em-cp">Copiar</button></div></div>` : ''}
      </div>
      <div class="stack">
        <div class="panel"><h2>Colar um e-mail de portal</h2><p class="sub">Copie o e-mail do lead (o texto todo) e cole aqui: o GiroAuto acha nome, telefone, e-mail, mensagem e o carro.</p>
          <textarea id="cl-t" rows="8" style="width:100%" placeholder="Cole aqui o conteúdo do e-mail do Webmotors, OLX, iCarros…"></textarea>
          <div id="cl-prev"></div>
          <div class="btnrow" style="margin-top:8px"><button class="btn" type="button" id="cl-ver">Ver o que foi encontrado</button><button class="btn primary" type="button" id="cl-ok">Criar lead</button></div></div>
        ${E?.recentes?.length ? `<div class="panel"><h2>E-mails processados</h2><div class="rglist">${E.recentes.map((r) => `<div class="rgrow"><span><b>${esc(r.portal || 'e-mail')}</b> <span class="sub">${esc(r.assunto || '')} · ${dhu(r.created_at)}</span>${r.erro ? `<br><span class="sub">${esc(r.erro)}</span>` : ''}</span>${r.lead_id ? `<button class="btn sm" type="button" data-lead="${r.lead_id}">Lead</button>` : `<span class="pill ${r.status === 'ok' ? 'p-ok' : 'p-muted'}">${esc(r.status)}</span>`}<span></span></div>`).join('')}</div></div>` : ''}
      </div></div>`;
  }
  function crPortaisBind() {
    const body = () => ({ user: $('#em-u').value, senha: $('#em-p').value, host: $('#em-h').value, port: $('#em-port').value, ativo: $('#em-on').checked, todos: $('#em-all').checked });
    if ($('#em-save')) $('#em-save').onclick = async () => { try { await api('PUT', '/api/crm/email', body()); toast('Configuração salva'); X.render(); } catch (e) { toast(e.message, 6000); } };
    if ($('#em-test')) $('#em-test').onclick = async () => {
      try { if ($('#em-p').value || $('#em-u').value) await api('PUT', '/api/crm/email', { ...body(), ativo: false }); await api('POST', '/api/crm/email/check', { teste: true }); toast('Conexão OK! Marque "Ler automaticamente" e salve.', 5000); }
      catch (e) { toast(e.message, 7000); }
    };
    if ($('#em-now')) $('#em-now').onclick = async () => { try { const r = await api('POST', '/api/crm/email/check', {}); toast(`${r.lidos} e-mail(s) de portal lido(s), ${r.leads} lead(s).`, 5000); X.render(); } catch (e) { toast(e.message, 7000); } };
    if ($('#em-rm')) $('#em-rm').onclick = async () => { await api('PUT', '/api/crm/email', { remover: true }); toast('Caixa desconectada'); X.render(); };
    if ($('#em-cp')) $('#em-cp').onclick = () => { (X.copyText || ((t) => navigator.clipboard.writeText(t)))($('#em-wh').value); toast('Endereço copiado'); };
    $('#cl-ver').onclick = async () => {
      try {
        const r = await api('POST', '/api/crm/email/colar', { preview: true, texto: $('#cl-t').value });
        const d = r.dados;
        $('#cl-prev').innerHTML = `<div class="${d.telefone || d.email ? 'okbox' : 'warnbox'}" style="margin-top:8px">Portal: <b>${esc(d.portal_nome || d.portal || 'não identificado')}</b> · Nome: <b>${esc(d.nome || '—')}</b> · Telefone: <b>${esc(d.telefone || '—')}</b> · E-mail: <b>${esc(d.email || '—')}</b>${d.mensagem ? `<br>Mensagem: ${esc(d.mensagem)}` : ''}<br>Carro: <b>${esc(r.veiculo?.titulo || d.veiculo || 'não identificado')}</b></div>`;
      } catch (e) { toast(e.message); }
    };
    $('#cl-ok').onclick = async () => {
      try {
        const r = await api('POST', '/api/crm/email/colar', { texto: $('#cl-t').value });
        if (!r.ok) return toast(r.erro || 'Não consegui ler esse e-mail.', 6000);
        toast(r.novo ? 'Lead criado' : 'Contato registrado no lead em aberto'); $('#cl-t').value = ''; $('#cl-prev').innerHTML = ''; leadModal(r.lead_id);
      } catch (e) { toast(e.message); }
    };
  }

  // Contador no menu: leads novos + sem resposta.
  async function crBadge() {
    if (!podeCrm() || Date.now() - CR.resumoEm < 60000) return;
    CR.resumoEm = Date.now();
    try {
      const r = await api('GET', '/api/crm/resumo');
      const n = r.novos || 0;
      const b = $('#c-crm'); if (b) { b.textContent = n ? String(n) : ''; b.classList.toggle('hot', !!r.atrasados); }
    } catch { /* sem acesso */ }
  }

  /* ======================= Contratos (v2.8) ======================= */
  const KT = { modo: 'lista', busca: '', preVehicle: null, ed: null, me: null, data: null };
  const kGet = (o, k) => k.split('.').reduce((a, p) => (a && typeof a === 'object' ? a[p] : undefined), o);
  const kSet = (o, k, v) => { const ps = k.split('.'); let a = o; for (const p of ps.slice(0, -1)) { if (!a[p] || typeof a[p] !== 'object') a[p] = {}; a = a[p]; } a[ps[ps.length - 1]] = v; };
  const podeContrato = () => can('vender') || can('cadastrar') || can('gestao');
  const vNome = (v) => `${v.marca} ${v.modelo}${v.ano_modelo ? ' ' + v.ano_modelo : ''}${v.placa ? ' · ' + v.placa : ''}${v.status === 'vendido' ? ' · vendido' : ''}`;
  const AVISO_JUR = 'Modelos de apoio, escritos com base no Código de Defesa do Consumidor, Código Civil, Código de Trânsito e LGPD. Cada loja deve revisar os textos com o seu advogado antes de usar e adaptar à sua realidade.';

  async function ktLoad() {
    const [M, L] = await Promise.all([api('GET', '/api/contracts/models'), api('GET', '/api/contracts')]);
    KT.data = { ...M, lista: L };
    return KT.data;
  }

  // Agrupa os campos do modelo em seções (o primeiro campo de cada grupo traz o nome).
  function ktSecoes(m) {
    const fixos = []; const opc = [];
    let grupo = 'Dados da loja';
    for (const c of m.campos) {
      if (c.grupo) grupo = c.grupo;
      if (c.se) opc.push(c); else {
        let s = fixos.find((x) => x.nome === grupo);
        if (!s) { s = { nome: grupo, campos: [] }; fixos.push(s); }
        s.campos.push(c);
      }
    }
    return { fixos, opc };
  }

  function ktCampo(c, dados) {
    const val = kGet(dados, c.k) ?? '';
    const w = `w${Math.min(6, c.w || 2)}`;
    const id = 'kf-' + c.k.replace(/\./g, '-');
    const inp = c.tipo === 'textarea'
      ? `<textarea id="${id}" data-k="${esc(c.k)}" rows="2">${esc(val)}</textarea>`
      : `<input id="${id}" data-k="${esc(c.k)}" ${c.tipo === 'date' ? 'type="date"' : 'type="text"'} ${c.tipo === 'money' ? 'inputmode="decimal" placeholder="0,00"' : ''} value="${esc(val)}">`;
    return `<div class="f ${w}"><label for="${id}">${esc(c.label)}</label>${inp}</div>`;
  }

  X.views.contratos = {
    async html() {
      if (!podeContrato()) return '<div class="err">Seu acesso não permite gerar contratos.</div>';
      if (KT.modo === 'gerar' && KT.ed) return ktFormHtml();
      if (KT.modo === 'modelo' && KT.me) return ktModeloHtml();
      const D = await ktLoad();
      const pv = KT.preVehicle ? S.vehicles.find((v) => v.id === KT.preVehicle) : null;
      const q = KT.busca.toLowerCase();
      const lista = D.lista.filter((c) => !q || [c.titulo, c.modelo_nome, c.cliente_nome, c.veiculo_resumo].join(' ').toLowerCase().includes(q));
      return `<div class="head"><div><h1>Contratos</h1><p>Escolha o modelo, puxe os dados do carro e do cliente, marque as cláusulas e imprima. Cláusulas usuais já vêm marcadas; as específicas (troca, financiamento, leilão, sinistro…) você marca quando se aplicam.</p></div></div>
        <div class="warnbox" style="margin-bottom:12px">⚖️ ${esc(AVISO_JUR)}</div>
        ${pv ? `<div class="infobox" style="margin-bottom:12px">Veículo selecionado: <b>${esc(vNome(pv))}</b>. Escolha o modelo abaixo. <button class="linkbtn" type="button" id="kt-novei">trocar/limpar</button></div>` : ''}
        <div class="ktgrid">${D.modelos.map((m) => `<div class="ktcard">
            <div class="ktc-h"><span class="ktc-i">${m.icone}</span><b>${esc(m.nome)}${m.proprio ? ' <span class="pill p-info">modelo da loja</span>' : m.personalizado ? ' <span class="pill p-info">personalizado</span>' : ''}</b></div>
            <p class="sub">${esc(m.descricao || '')}</p>
            <p class="sub">${m.clausulas.filter((c) => c.padrao).length} cláusulas usuais · ${m.clausulas.filter((c) => !c.padrao).length} opcionais</p>
            <div class="btnrow"><button class="btn sm primary" type="button" data-kg="${esc(m.key)}">Gerar</button>${can('config') ? `<button class="btn sm" type="button" data-km="${esc(m.key)}">Editar modelo</button>` : ''}</div>
          </div>`).join('')}</div>
        <div class="panel" style="margin-top:16px"><div class="btnrow" style="justify-content:space-between;align-items:center"><h3 style="margin:0">Contratos emitidos (${D.lista.length})</h3><input id="kt-busca" placeholder="Buscar por cliente, carro, placa…" value="${esc(KT.busca)}" style="max-width:280px"></div>
          ${lista.length ? `<div class="table-wrap"><table class="tbl compact"><thead><tr><th>Data</th><th>Documento</th><th>Cliente</th><th>Veículo</th><th>Por</th><th></th></tr></thead><tbody>${lista.map((c) => `<tr>
            <td>${fmtDate(c.created_at)}</td><td><b>${esc(c.modelo_nome || c.titulo)}</b></td><td>${esc(c.cliente_nome || '—')}</td>
            <td>${c.vehicle_id ? `<button class="vlink" type="button" data-vp="${c.vehicle_id}">${esc(c.veiculo_resumo || 'ver carro')}</button>` : esc(c.veiculo_resumo || '—')}</td><td class="sub">${esc(c.user_name || '')}</td>
            <td class="r"><div class="btnrow" style="justify-content:flex-end;gap:4px;flex-wrap:nowrap"><a class="btn sm" href="${esc(c.print_url)}" target="_blank" rel="noopener">Imprimir</a><button class="btn sm" type="button" data-ke="${c.id}">Abrir</button><button class="btn sm ghost" type="button" data-kc="${c.id}" title="Usar como base para um novo contrato">Copiar</button>${can('excluir') || can('gestao') ? `<button class="btn sm ghost danger" type="button" data-kx="${c.id}">Excluir</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div>`
          : `<p class="sub">${D.lista.length ? 'Nada encontrado.' : 'Nenhum contrato emitido ainda.'}</p>`}</div>`;
    },
    bind() {
      if (KT.modo === 'gerar' && KT.ed) return ktFormBind();
      if (KT.modo === 'modelo' && KT.me) return ktModeloBind();
      $$('[data-kg]').forEach((b) => { b.onclick = () => ktNovo(b.dataset.kg, { vehicle_id: KT.preVehicle }); });
      $$('[data-km]').forEach((b) => { b.onclick = () => { KT.me = JSON.parse(JSON.stringify(KT.data.modelos.find((m) => m.key === b.dataset.km))); KT.modo = 'modelo'; X.render(); }; });
      $$('[data-ke]').forEach((b) => { b.onclick = () => ktAbrir(Number(b.dataset.ke), false); });
      $$('[data-kc]').forEach((b) => { b.onclick = () => ktAbrir(Number(b.dataset.kc), true); });
      $$('[data-kx]').forEach((b) => {
        b.onclick = () => confirmBox('Excluir este contrato do histórico?', 'O documento já impresso não é afetado.', 'Excluir', async () => { await api('DELETE', `/api/contracts/${b.dataset.kx}`); toast('Contrato excluído'); X.render(); }, true);
      });
      if ($('#kt-novei')) $('#kt-novei').onclick = () => { KT.preVehicle = null; X.render(); };
      const busca = $('#kt-busca');
      if (busca) busca.oninput = () => { KT.busca = busca.value; clearTimeout(KT.tb); KT.tb = setTimeout(() => { X.render().then?.(() => { const i = $('#kt-busca'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 350); };
    },
  };

  async function ktContatos() {
    if (KT.contatos) return KT.contatos;
    try { KT.contatos = (await api('GET', '/api/contacts')).contatos || []; } catch { KT.contatos = []; }
    return KT.contatos;
  }

  async function ktNovo(chave, { vehicle_id, contact_id } = {}) {
    const m = (KT.data?.modelos || (await ktLoad()).modelos).find((x) => x.key === chave);
    if (!m) return toast('Modelo não encontrado.');
    let P;
    try { P = await api('POST', '/api/contracts/prefill', { modelo: chave, vehicle_id, contact_id }); } catch (e) { return toast(e.message); }
    const sel = Object.fromEntries(m.clausulas.map((c) => [c.key, !!c.padrao || P.marcar.includes(c.key)]));
    KT.ed = { id: null, m, dados: P.dados, sel, textos: {}, extras: [], vehicle_id: vehicle_id || null, contact_id: contact_id || null, titulo: m.titulo, aviso: P.aviso || '' };
    KT.modo = 'gerar';
    await ktContatos();
    await X.render(); window.scrollTo(0, 0);
  }

  async function ktAbrir(id, copia) {
    let c;
    try { c = await api('GET', `/api/contracts/${id}`); } catch (e) { return toast(e.message); }
    const modelos = KT.data?.modelos || (await ktLoad()).modelos;
    const m = modelos.find((x) => x.key === c.modelo);
    if (!m) return toast('O modelo deste contrato foi excluído. Abra pelo botão Imprimir.');
    const sel = Object.fromEntries(m.clausulas.map((x) => [x.key, false]));
    const textos = {}; const extras = [];
    for (const cl of c.clausulas) {
      const ref = m.clausulas.find((x) => x.key === cl.key);
      if (ref) { sel[cl.key] = true; if (cl.texto !== ref.texto) textos[cl.key] = cl.texto; } else extras.push({ key: cl.key, titulo: cl.titulo, texto: cl.texto });
    }
    KT.ed = { id: copia ? null : c.id, m, dados: c.dados, sel, textos, extras, vehicle_id: c.vehicle_id, contact_id: c.contact_id, titulo: c.titulo };
    if (copia) { KT.ed.dados.geral = { ...(KT.ed.dados.geral || {}), data: today() }; }
    KT.modo = 'gerar';
    await ktContatos();
    await X.render(); window.scrollTo(0, 0);
  }

  // Cláusulas finais na ordem do modelo; as avulsas entram antes das disposições gerais/LGPD/foro.
  function ktClausulas() {
    const E = KT.ed;
    const fim = ['integralidade', 'lgpd', 'lgpd_marketing', 'foro'];
    const marcadas = E.m.clausulas.filter((c) => E.sel[c.key]).map((c) => ({ key: c.key, titulo: c.titulo, texto: E.textos[c.key] ?? c.texto }));
    const extras = E.extras.filter((x) => x.titulo.trim() && x.texto.trim());
    const i = marcadas.findIndex((c) => fim.includes(c.key));
    if (i < 0) return [...marcadas, ...extras];
    return [...marcadas.slice(0, i), ...extras, ...marcadas.slice(i)];
  }

  function ktOpcHtml() {
    const E = KT.ed;
    const { opc } = ktSecoes(E.m);
    const ativos = opc.filter((c) => E.sel[c.se]);
    if (!ativos.length) return '';
    const porCl = {};
    for (const c of ativos) (porCl[c.se] = porCl[c.se] || []).push(c);
    return `<div class="ktsec"><h4>Dados das cláusulas marcadas</h4>${Object.entries(porCl).map(([k, cs]) => `<div class="ktsub">${esc(E.m.clausulas.find((c) => c.key === k)?.titulo || k)}</div><div class="fields">${cs.map((c) => ktCampo(c, E.dados)).join('')}</div>`).join('')}</div>`;
  }

  function ktFormHtml() {
    const E = KT.ed; const m = E.m;
    const { fixos } = ktSecoes(m);
    const veics = [...S.vehicles].filter((v) => v.status !== 'vendido' || !v.vendido_em || Date.now() - Date.parse(String(v.vendido_em).replace(' ', 'T') + 'Z') < 400 * 864e5 || v.id === E.vehicle_id)
      .sort((a, b) => (a.status === 'vendido') - (b.status === 'vendido') || vNome(a).localeCompare(vNome(b)));
    const sec = (s) => {
      const loja = s.nome === 'Dados da loja';
      const inner = `<div class="fields">${s.campos.map((c) => ktCampo(c, E.dados)).join('')}</div>`;
      return loja
        ? (() => { const L = E.dados.loja || {}; const falta = !L.razao_social || !L.cnpj || !L.representante;
          return `<details class="ktsec ktloja" ${falta ? 'open' : ''}><summary><h4 style="display:inline">🏢 Dados da loja</h4> ${falta ? '<span class="pill p-warn">complete razão social, CNPJ e representante</span>' : `<span class="sub">${esc(L.razao_social)} · CNPJ ${esc(L.cnpj)} — clique para conferir ou editar</span>`}</summary><p class="sub" style="margin:6px 0 8px">O que você mudar aqui fica salvo para os próximos contratos. Também dá para preencher em Configurações &gt; Dados da loja para contratos.</p>${inner}</details>`; })()
        : `<div class="ktsec"><h4>${esc(s.nome)}</h4>${inner}</div>`;
    };
    const cls = m.clausulas;
    return `<div class="head"><div><h1>${m.icone} ${esc(m.nome)}</h1><p>${E.id ? `Editando o contrato nº ${E.id}.` : 'Novo documento.'} A prévia à direita mostra o texto final; espaços em branco ficam com linha para preencher à mão.</p></div>
        <div class="btnrow"><button class="btn" type="button" id="kt-back">Voltar</button><button class="btn" type="button" id="kt-save">Salvar</button><button class="btn primary" type="button" id="kt-print">Salvar e imprimir</button></div></div>
      <div class="ktwrap">
        <div class="ktform">
          ${E.aviso ? `<div class="warnbox">${esc(E.aviso)} <button class="btn sm" type="button" id="kt-topf">Usar esse modelo</button></div>` : ''}
          <div class="ktsec"><div class="fields">
            <div class="f w3"><label for="kt-v">Veículo (puxa os dados)</label><select id="kt-v"><option value="">— nenhum / digitar —</option>${veics.map((v) => `<option value="${v.id}" ${v.id === E.vehicle_id ? 'selected' : ''}>${esc(vNome(v))}</option>`).join('')}</select></div>
            <div class="f w3"><label for="kt-c">Cliente dos contatos (opcional)</label><select id="kt-c"><option value="">— nenhum / digitar —</option>${(KT.contatos || []).map((c) => `<option value="${c.id}" ${c.id === E.contact_id ? 'selected' : ''}>${esc(c.nome || c.telefone)}${c.nome ? ' · ' + esc(c.telefone) : ''}</option>`).join('')}</select></div>
            <div class="f w6"><label for="kt-ti">Título do documento</label><input id="kt-ti" value="${esc(E.titulo)}"></div>
          </div></div>
          ${fixos.map(sec).join('')}
          <div class="ktsec"><h4>Cláusulas</h4>
            <p class="sub">Marcadas = entram no contrato. <span class="pill p-ok">usual</span> já vem marcada; <span class="pill p-muted">específica</span> marque quando o caso pedir. "Editar" muda o texto só neste contrato.</p>
            <div class="ktcls">${cls.map((c) => `<div class="ktcl ${E.sel[c.key] ? 'on' : ''}">
                <label class="ktcl-h"><input type="checkbox" data-ck="${esc(c.key)}" ${E.sel[c.key] ? 'checked' : ''}><span><b>${esc(c.titulo)}</b> <span class="pill ${c.padrao ? 'p-ok' : 'p-muted'}">${c.padrao ? 'usual' : 'específica'}</span>${E.textos[c.key] !== undefined ? ' <span class="pill p-warn">texto editado</span>' : ''}</span></label>
                <button class="linkbtn" type="button" data-cte="${esc(c.key)}">${E.textos[c.key] !== undefined ? 'editar' : 'ver / editar'}</button>
                <div class="ktcl-t" data-ctb="${esc(c.key)}" hidden><textarea rows="5" data-ctx="${esc(c.key)}">${esc(E.textos[c.key] ?? c.texto)}</textarea>${E.textos[c.key] !== undefined ? `<button class="linkbtn" type="button" data-ctr="${esc(c.key)}">voltar ao texto do modelo</button>` : ''}</div>
              </div>`).join('')}</div>
            <div id="kt-extras">${E.extras.map((x, i) => `<div class="ktcl on"><div class="fields"><div class="f w6"><label>Cláusula avulsa — título</label><input data-xt="${i}" value="${esc(x.titulo)}"></div><div class="f w6"><label>Texto</label><textarea rows="4" data-xx="${i}">${esc(x.texto)}</textarea></div></div><button class="linkbtn" type="button" data-xr="${i}">remover</button></div>`).join('')}</div>
            <button class="btn sm" type="button" id="kt-addx">+ Cláusula avulsa neste contrato</button>
          </div>
          <div id="kt-opc">${ktOpcHtml()}</div>
          <p class="note">⚖️ ${esc(AVISO_JUR)}</p>
        </div>
        <div class="ktprev"><div class="ktprev-h"><b>Prévia</b><span class="sub" id="kt-pst"></span></div><div class="ktdoc" id="kt-doc"><div class="loading">Gerando prévia…</div></div></div>
      </div>`;
  }

  function ktPreview() {
    clearTimeout(KT.tp);
    KT.tp = setTimeout(async () => {
      const E = KT.ed; if (!E || !$('#kt-doc')) return;
      try {
        const r = await api('POST', '/api/contracts/preview', { modelo: E.m.key, dados: E.dados, clausulas: ktClausulas(), titulo: E.titulo });
        if ($('#kt-doc')) $('#kt-doc').innerHTML = r.html;
      } catch (e) { if ($('#kt-doc')) $('#kt-doc').innerHTML = `<div class="err">${esc(e.message)}</div>`; }
    }, 350);
  }

  function ktBindCampos(root) {
    $$('[data-k]', root).forEach((el) => { el.oninput = () => { kSet(KT.ed.dados, el.dataset.k, el.value); ktPreview(); }; });
  }

  async function ktSalvar(imprimir) {
    const E = KT.ed;
    const w = imprimir ? window.open('about:blank', '_blank') : null;
    try {
      const body = { modelo: E.m.key, dados: E.dados, clausulas: ktClausulas(), titulo: E.titulo, vehicle_id: E.vehicle_id, contact_id: E.contact_id };
      const c = E.id ? await api('PUT', `/api/contracts/${E.id}`, body) : await api('POST', '/api/contracts', body);
      E.id = c.id;
      toast(`Contrato nº ${c.id} salvo`);
      if (w) w.location = c.print_url;
      const h = $('.head p'); if (h) h.textContent = `Editando o contrato nº ${c.id}. Salve de novo depois de qualquer alteração.`;
    } catch (e) { if (w) w.close(); toast(e.message, 6000); }
  }

  function ktFormBind() {
    const E = KT.ed;
    ktBindCampos(document);
    $('#kt-back').onclick = () => { KT.modo = 'lista'; KT.ed = null; X.render(); };
    $('#kt-save').onclick = () => ktSalvar(false);
    $('#kt-print').onclick = () => ktSalvar(true);
    $('#kt-ti').oninput = () => { E.titulo = $('#kt-ti').value; ktPreview(); };
    const repuxar = async () => {
      try {
        const P = await api('POST', '/api/contracts/prefill', { modelo: E.m.key, vehicle_id: E.vehicle_id, contact_id: E.contact_id });
        // Atualiza veículo e cliente com o que veio; mantém o que o usuário já digitou nos outros campos.
        for (const g of Object.keys(P.dados)) {
          if (g === 'loja' || g === 'geral') continue;
          for (const [k, v] of Object.entries(P.dados[g] || {})) if (v !== '' && v !== undefined) kSet(E.dados, `${g}.${k}`, v);
        }
        for (const k of P.marcar) E.sel[k] = true;
        E.aviso = P.aviso || '';
        X.render();
      } catch (e) { toast(e.message); }
    };
    if ($('#kt-topf')) $('#kt-topf').onclick = () => ktNovo('venda_pf', { vehicle_id: E.vehicle_id, contact_id: E.contact_id });
    $('#kt-v').onchange = () => { E.vehicle_id = Number($('#kt-v').value) || null; if (E.vehicle_id) repuxar(); };
    $('#kt-c').onchange = () => { E.contact_id = Number($('#kt-c').value) || null; if (E.contact_id) repuxar(); };
    $$('[data-ck]').forEach((cb) => {
      cb.onchange = () => {
        E.sel[cb.dataset.ck] = cb.checked;
        cb.closest('.ktcl').classList.toggle('on', cb.checked);
        $('#kt-opc').innerHTML = ktOpcHtml(); ktBindCampos($('#kt-opc'));
        ktPreview();
      };
    });
    $$('[data-cte]').forEach((b) => { b.onclick = () => { const box = $(`[data-ctb="${b.dataset.cte}"]`); box.hidden = !box.hidden; }; });
    $$('[data-ctx]').forEach((t) => {
      t.oninput = () => {
        const k = t.dataset.ctx; const orig = E.m.clausulas.find((c) => c.key === k)?.texto;
        if (t.value.trim() === String(orig).trim()) delete E.textos[k]; else E.textos[k] = t.value;
        if (!E.sel[k]) { E.sel[k] = true; const cb = $(`[data-ck="${k}"]`); if (cb) { cb.checked = true; cb.closest('.ktcl').classList.add('on'); } }
        ktPreview();
      };
    });
    $$('[data-ctr]').forEach((b) => { b.onclick = () => { delete E.textos[b.dataset.ctr]; X.render(); }; });
    $('#kt-addx').onclick = () => { E.extras.push({ key: 'avulsa_' + Date.now().toString(36), titulo: '', texto: '' }); X.render(); };
    $$('[data-xt]').forEach((i) => { i.oninput = () => { E.extras[Number(i.dataset.xt)].titulo = i.value; ktPreview(); }; });
    $$('[data-xx]').forEach((i) => { i.oninput = () => { E.extras[Number(i.dataset.xx)].texto = i.value; ktPreview(); }; });
    $$('[data-xr]').forEach((b) => { b.onclick = () => { E.extras.splice(Number(b.dataset.xr), 1); X.render(); }; });
    ktPreview();
  }

  /* ---- Editor do modelo (por loja) ---- */
  function ktModeloHtml() {
    const m = KT.me;
    const vars = [...m.campos.map((c) => [c.k, c.label]), ['veiculo_resumo', 'Resumo do veículo (marca, modelo, ano, placa…)'], ['geral.data_extenso', 'Data por extenso']];
    const money = m.campos.filter((c) => c.tipo === 'money').map((c) => [c.k + '_extenso', c.label.replace(' (R$)', '') + ' por extenso']);
    return `<div class="head"><div><h1>Editar modelo: ${esc(m.nome)}</h1><p>As mudanças valem só para a sua loja e para os próximos contratos. Os contratos já emitidos não mudam.</p></div>
        <div class="btnrow"><button class="btn" type="button" id="km-back">Voltar</button>
          ${m.proprio ? '<button class="btn danger" type="button" id="km-del">Excluir modelo</button>' : m.personalizado ? '<button class="btn" type="button" id="km-reset">Restaurar o padrão</button>' : ''}
          <button class="btn" type="button" id="km-dup">Duplicar</button><button class="btn primary" type="button" id="km-save">Salvar modelo</button></div></div>
      <div class="warnbox" style="margin-bottom:12px">⚖️ ${esc(AVISO_JUR)}</div>
      <div class="ktwrap">
        <div class="ktform">
          <div class="ktsec"><div class="fields">
            <div class="f w3"><label for="km-n">Nome do modelo</label><input id="km-n" value="${esc(m.nome)}"></div>
            <div class="f w3"><label for="km-t">Título no documento</label><input id="km-t" value="${esc(m.titulo)}"></div>
            <div class="f w6"><label for="km-d">Descrição</label><input id="km-d" value="${esc(m.descricao || '')}"></div>
            <label class="f w6" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" id="km-w" ${m.testemunhas ? 'checked' : ''} style="width:auto"> Linhas para 2 testemunhas</label>
          </div></div>
          <div class="ktsec"><h4>Cláusulas (na ordem do documento)</h4>
            <p class="sub">"Marcada por padrão" = já vem selecionada ao gerar. Use as setas para mudar a ordem.</p>
            ${m.clausulas.map((c, i) => `<div class="ktcl on">
              <div class="ktcl-bar"><span class="sub">${i + 1}.</span><input data-mt="${i}" value="${esc(c.titulo)}" placeholder="Título"><label class="sub" style="white-space:nowrap"><input type="checkbox" data-mp="${i}" ${c.padrao ? 'checked' : ''}> marcada por padrão</label>
                <button class="btn sm ghost" type="button" data-mu="${i}" title="Subir" ${i === 0 ? 'disabled' : ''}>↑</button><button class="btn sm ghost" type="button" data-md="${i}" title="Descer" ${i === m.clausulas.length - 1 ? 'disabled' : ''}>↓</button><button class="btn sm ghost danger" type="button" data-mr="${i}" title="Remover">✕</button></div>
              <textarea rows="4" data-mx="${i}">${esc(c.texto)}</textarea></div>`).join('')}
            <button class="btn sm" type="button" id="km-add">+ Nova cláusula</button>
          </div>
        </div>
        <div class="ktprev"><div class="ktprev-h"><b>Campos que podem ir no texto</b></div><div class="ktvars"><p class="sub">Clique para copiar e cole no texto da cláusula. No contrato, vira o dado preenchido.</p>${[...vars, ...money].map(([k, l]) => `<button class="ktvar" type="button" data-cv="{{${esc(k)}}}"><code>{{${esc(k)}}}</code><span>${esc(l)}</span></button>`).join('')}</div></div>
      </div>`;
  }

  function ktModeloBind() {
    const m = KT.me;
    const ler = () => {
      m.nome = $('#km-n').value; m.titulo = $('#km-t').value; m.descricao = $('#km-d').value; m.testemunhas = $('#km-w').checked;
      m.clausulas.forEach((c, i) => { c.titulo = $(`[data-mt="${i}"]`).value; c.texto = $(`[data-mx="${i}"]`).value; c.padrao = $(`[data-mp="${i}"]`).checked; });
    };
    $('#km-back').onclick = () => { KT.modo = 'lista'; KT.me = null; X.render(); };
    $$('[data-mu]').forEach((b) => { b.onclick = () => { ler(); const i = Number(b.dataset.mu); [m.clausulas[i - 1], m.clausulas[i]] = [m.clausulas[i], m.clausulas[i - 1]]; X.render(); }; });
    $$('[data-md]').forEach((b) => { b.onclick = () => { ler(); const i = Number(b.dataset.md); [m.clausulas[i + 1], m.clausulas[i]] = [m.clausulas[i], m.clausulas[i + 1]]; X.render(); }; });
    $$('[data-mr]').forEach((b) => { b.onclick = () => { ler(); const i = Number(b.dataset.mr); confirmBox('Remover esta cláusula do modelo?', esc(m.clausulas[i].titulo), 'Remover', async () => { m.clausulas.splice(i, 1); setTimeout(() => X.render(), 0); }, true); }; });
    $('#km-add').onclick = () => { ler(); m.clausulas.push({ key: 'propria_' + Date.now().toString(36), titulo: 'Nova cláusula', texto: '', padrao: true, propria: true }); X.render(); };
    $$('[data-cv]').forEach((b) => { b.onclick = () => { X.copyText ? X.copyText(b.dataset.cv) : navigator.clipboard?.writeText(b.dataset.cv); toast(`${b.dataset.cv} copiado`); }; });
    $('#km-save').onclick = async () => {
      ler();
      try { const r = await api('PUT', `/api/contracts/models/${encodeURIComponent(m.key)}`, { nome: m.nome, titulo: m.titulo, descricao: m.descricao, testemunhas: m.testemunhas, clausulas: m.clausulas }); KT.me = r; toast('Modelo salvo'); KT.modo = 'lista'; KT.me = null; X.render(); }
      catch (e) { toast(e.message, 6000); }
    };
    $('#km-dup').onclick = async () => {
      ler();
      try { const r = await api('POST', `/api/contracts/models/${encodeURIComponent(m.key)}/duplicate`, { nome: `${m.nome} (cópia)` }); KT.me = r; toast('Cópia criada: edite à vontade'); X.render(); }
      catch (e) { toast(e.message); }
    };
    const apagar = (msg) => async () => { await api('DELETE', `/api/contracts/models/${encodeURIComponent(m.key)}`); toast(msg); KT.modo = 'lista'; KT.me = null; setTimeout(() => X.render(), 0); };
    if ($('#km-reset')) $('#km-reset').onclick = () => confirmBox('Restaurar o texto padrão?', 'As alterações da loja neste modelo serão perdidas.', 'Restaurar', apagar('Modelo restaurado'));
    if ($('#km-del')) $('#km-del').onclick = () => confirmBox('Excluir este modelo da loja?', 'Os contratos já emitidos continuam no histórico.', 'Excluir', apagar('Modelo excluído'), true);
  }

  // Atalho a partir do carro (popup do veículo).
  X.contratoDoCarro = (id) => { KT.preVehicle = id; KT.modo = 'lista'; KT.ed = null; closeModal(); if (location.hash === '#contratos') X.render(); else location.hash = 'contratos'; };

  /* ======================= Comandos de voz (v2.15) ======================= */
  // Botão de microfone: o usuário fala (ou digita) e o GiroAuto entende e faz, depois de um toque para confirmar.
  const VZ = { rec: null, media: null, chunks: [], r: null };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  function vozFab() {
    if ($('#vozFab') || !S.me) return;
    document.body.insertAdjacentHTML('beforeend', '<button id="vozFab" type="button" title="Comando de voz: fale o que aconteceu e o GiroAuto atualiza" aria-label="Comando de voz"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg></button>');
    $('#vozFab').onclick = () => vozModal();
    if (!$('#vozSide')) $('.side-foot .store')?.insertAdjacentHTML('beforebegin', '<button class="btn sm" id="vozSide" type="button" title="Fale o que aconteceu e o GiroAuto atualiza">🎤 Comando de voz</button>');
    if ($('#vozSide')) $('#vozSide').onclick = () => vozModal();
  }
  function vozModal() {
    VZ.r = null;
    modal(`<div id="vozBox"><h3>🎤 Comando de voz</h3>
      <p class="sub" style="margin:0 0 10px">Fale do jeito que contaria para alguém da loja. Ex.: <i>"a Ecosport 2009 foi para o lavador do Alemão"</i>, <i>"divulgue o Jetta no Instagram"</i>, <i>"o ATPV da Biz foi emitido e entregue ao comprador"</i>, <i>"mova o lead da Maria para arquivados"</i>, <i>"agende test-drive do Onix com o João amanhã às 15h"</i>, <i>"a conta de energia foi paga"</i>.
      <button class="linkbtn" type="button" id="vz-ajuda">o que dá para pedir?</button></p>
      <div id="vz-lista" class="sub" hidden style="margin:0 0 10px;line-height:1.5">
        <b>Carros:</b> onde está (pátio, oficina, lavador, cliente), preparação e serviços feitos, preço e oferta, km/cor/placa, custos, vendido, documentação (ATPV, comunicação de venda, transferência), pendências (multa, IPVA…).<br>
        <b>Divulgação:</b> publicar no Instagram, publicar ou republicar no Marketplace, pausar/ativar/encerrar campanha.<br>
        <b>CRM:</b> novo lead, mover de etapa (arquivar, perdido com o motivo), anotar ligação ou conversa, agendar visita/test-drive, resultado da visita, tarefas.<br>
        <b>Loja:</b> conta paga, nova despesa, abrir uma tela ("abra o CRM", "abre o Jetta"), perguntas ("quantos carros estão na oficina?").
      </div>
      <div class="vozmic"><button class="vozbtn" id="vz-mic" type="button" aria-label="Falar">🎤</button><span id="vz-st" class="sub">Toque no microfone e fale. Toque de novo para parar.</span></div>
      <textarea id="vz-t" rows="2" placeholder="…ou digite o comando aqui"></textarea>
      <div class="btnrow" style="margin-top:6px;align-items:center"><button class="btn primary" id="vz-go" type="button">Entender</button>
        <label class="chip" title="Para usar com as mãos ocupadas: executa sem pedir confirmação e responde falando"><input type="checkbox" id="vz-auto" ${vozPref('auto') ? 'checked' : ''}> Fazer direto</label>
        <label class="chip"><input type="checkbox" id="vz-fala" ${vozPref('fala', true) ? 'checked' : ''}> Responder falando</label></div>
      <div id="vz-out"></div>
      <div class="modal-foot"><button class="btn" data-close type="button">Fechar</button></div></div>`, true);
    $('#vz-mic').onclick = () => (VZ.ativo ? vozParar() : vozOuvir());
    $('#vz-ajuda').onclick = () => { $('#vz-lista').hidden = !$('#vz-lista').hidden; };
    $('#vz-auto').onchange = () => vozPref('auto', $('#vz-auto').checked);
    $('#vz-fala').onchange = () => { vozPref('fala', $('#vz-fala').checked); if (!$('#vz-fala').checked) try { speechSynthesis.cancel(); } catch { /* sem voz */ } };
    $('#vz-go').onclick = () => vozEnviar({ texto: $('#vz-t').value });
    $('#vz-t').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#vz-go').click(); } };
    setTimeout(() => vozOuvir(), 150);
  }
  const vzSt = (t) => { if ($('#vz-st')) $('#vz-st').textContent = t; };
  function vozPref(k, v) {
    try { if (typeof v === 'boolean') localStorage.setItem(`giro_voz_${k}`, v ? '1' : '0'); const x = localStorage.getItem(`giro_voz_${k}`); return x === null ? false : x === '1'; } catch { return false; }
  }
  const vozFalaOn = () => { try { const x = localStorage.getItem('giro_voz_fala'); return x === null ? true : x === '1'; } catch { return true; } };
  function falar(t) {
    if (!t || !vozFalaOn() || !window.speechSynthesis) return;
    try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(String(t).replace(/R\$\s?/g, '').replace(/\(([A-Z]{3}\d\w\d{2})\)/g, '')); u.lang = 'pt-BR'; u.rate = 1.05; speechSynthesis.speak(u); } catch { /* sem voz */ }
  }
  function vozOuvir() {
    if (SR) {
      const rec = new SR(); VZ.rec = rec; VZ.ativo = true; VZ.final = '';
      rec.lang = 'pt-BR'; rec.interimResults = true; rec.continuous = false;
      rec.onresult = (e) => { let txt = ''; for (const r of e.results) txt += r[0].transcript; $('#vz-t').value = txt; if (e.results[e.results.length - 1].isFinal) VZ.final = txt; };
      rec.onerror = (e) => { VZ.ativo = false; $('#vz-mic')?.classList.remove('on'); vzSt(e.error === 'not-allowed' ? 'Microfone bloqueado: libere o microfone para este site ou digite o comando.' : 'Não ouvi direito. Toque e fale de novo, ou digite.'); };
      rec.onend = () => { VZ.ativo = false; $('#vz-mic')?.classList.remove('on'); const t = ($('#vz-t')?.value || '').trim(); if (t && !VZ.enviando) vozEnviar({ texto: t }); else if (!t) vzSt('Toque no microfone e fale.'); };
      try { rec.start(); $('#vz-mic').classList.add('on'); vzSt('Ouvindo…'); } catch { VZ.ativo = false; }
      return;
    }
    // Sem reconhecimento de fala no navegador: grava o áudio e manda para a IA transcrever.
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { vzSt('Este navegador não grava áudio. Digite o comando.'); return; }
    navigator.mediaDevices.getUserMedia({ audio: true }).then((stream) => {
      const mr = new MediaRecorder(stream); VZ.media = mr; VZ.chunks = []; VZ.ativo = true;
      mr.ondataavailable = (e) => { if (e.data.size) VZ.chunks.push(e.data); };
      mr.onstop = () => { stream.getTracks().forEach((t) => t.stop()); VZ.ativo = false; $('#vz-mic')?.classList.remove('on'); const blob = new Blob(VZ.chunks, { type: mr.mimeType || 'audio/webm' }); if (VZ.descartar) { VZ.descartar = false; return; } if (blob.size > 2000) vozEnviar({ audio: blob }); else vzSt('Não gravou nada. Tente de novo.'); };
      VZ.descartar = false; mr.start(); $('#vz-mic').classList.add('on'); vzSt('Gravando… toque de novo para enviar.');
      setTimeout(() => { if (mr.state === 'recording') mr.stop(); }, 30000);
    }).catch(() => vzSt('Microfone bloqueado: libere o microfone para este site ou digite o comando.'));
  }
  function vozParar() { try { VZ.rec?.stop(); } catch { /* já parou */ } try { if (VZ.media?.state === 'recording') VZ.media.stop(); } catch { /* já parou */ } }
  async function vozEnviar({ texto, audio }) {
    if (!texto?.trim() && !audio) { $('#vz-t').focus(); return; }
    if (!audio && VZ.ativo) { VZ.descartar = true; vozParar(); }
    VZ.enviando = true; vzSt('Entendendo…'); $('#vz-go').disabled = true;
    try {
      let r;
      if (audio) { const fd = new FormData(); fd.append('audio', audio, 'comando.webm'); r = await api('POST', '/api/voz/interpretar', fd); }
      else r = await api('POST', '/api/voz/interpretar', { texto });
      VZ.r = r; if (r.transcricao && $('#vz-t')) $('#vz-t').value = r.transcricao;
      const ok = r.acoes.filter((a) => a.ok);
      if (vozPref('auto') && ok.length && !r.duvida) { vzSt('Fazendo…'); await vozExecutar(ok); return; }
      vozMostrar(r); vzSt(ok.length ? 'Confira e confirme.' : '');
      falar(r.duvida || (ok.length ? `${ok.map((a) => a.texto).join('. ')}. Confirma?` : r.resposta || 'Não entendi o que fazer.'));
    } catch (e) { vzSt(e.message); }
    VZ.enviando = false; if ($('#vz-go')) $('#vz-go').disabled = false;
  }
  function vozMostrar(r) {
    const ok = r.acoes.filter((a) => a.ok);
    $('#vz-out').innerHTML = `${r.duvida ? `<div class="warnbox" style="margin-top:10px">${esc(r.duvida)}</div>` : ''}
      ${r.acoes.length ? `<div class="vzacoes">${r.acoes.map((a, i) => `<label class="vza ${a.ok ? '' : 'bad'}"><input type="checkbox" data-vza="${i}" ${a.ok ? 'checked' : 'disabled'}><span><b>${esc(a.tipo_label)}</b><br>${esc(a.texto || '')}${a.ok ? '' : `<br><span class="neg">${esc(a.erro)}</span>`}</span></label>`).join('')}</div>` : (r.duvida ? '' : `<div class="warnbox" style="margin-top:10px">${esc(r.resposta || 'Não entendi o que fazer. Fale o modelo do carro e o que aconteceu.')}</div>`)}
      ${ok.length ? `<div class="btnrow" style="margin-top:8px"><button class="btn primary" id="vz-ok" type="button">Confirmar e fazer</button></div>` : ''}`;
    if ($('#vz-ok')) $('#vz-ok').onclick = async () => {
      const sel = $$('[data-vza]').filter((c) => c.checked).map((c) => r.acoes[Number(c.dataset.vza)]);
      if (!sel.length) return;
      $('#vz-ok').disabled = true;
      try { await vozExecutar(sel); } catch (e) { toast(e.message); if ($('#vz-ok')) $('#vz-ok').disabled = false; }
    };
  }
  async function vozExecutar(acoes) {
    const x = await api('POST', '/api/voz/executar', { acoes });
    // v2.21: "abra o CRM", "abre o Jetta", "abre o lead da Maria" levam direto para a tela
    const abrir = x.feitas.find((a) => a.feito && a.tipo === 'abrir');
    const resto = x.feitas.filter((a) => a.tipo !== 'abrir');
    if (resto.length) { falar(x.fala); toast(x.fala, 7000); }
    if ($('#vz-out')) { $('#vz-out').innerHTML = resto.length ? `<div class="okbox" style="margin-top:10px">${esc(x.fala)}</div>` : ''; vzSt('Pronto. Toque no microfone para outro comando.'); }
    await X.loadVehicles();
    if (abrir) {
      closeModal();
      if (abrir.lead_id) { if (S.view !== 'crm') X.go('crm'); setTimeout(() => leadModal(abrir.lead_id), S.view === 'crm' ? 0 : 600); return; }
      if (abrir.ir) { X.go(abrir.ir); return; }
    }
    if (S.view !== 'novo') X.render();
  }
  // Configurações > Minha conta: chaves para a Siri (Atalhos do iPhone) e para a Alexa, uma por aparelho.
  async function vozConfigPanel() {
    const col = $('#cfgV2'); if (!col || $('#cfgVoz')) return;
    const st = await api('GET', '/api/voz/chave').catch(() => null); if (!st || $('#cfgVoz')) return;
    const copiar = (id) => async () => { const el = $(id); try { await navigator.clipboard.writeText(el.value); toast('Copiado'); } catch { el.select(); } };
    const passosSiri = (chave) => {
      const link = `${st.url}?chave=${chave}&formato=texto`;
      return `<div class="f" style="margin-top:10px"><label for="vz-link">Seu link da Siri (use no passo 4)</label><div class="obrow"><input readonly id="vz-link" value="${esc(link)}"><button class="btn sm" type="button" id="vz-linkc">Copiar link</button></div></div>
      <ol class="note vzpassos">
        <li>No iPhone, abra o app <b>Atalhos</b> (ícone azul e rosa; se não tiver, baixe na App Store). Na aba <b>Atalhos</b>, toque no <b>+</b> no canto de cima.</li>
        <li>Toque no nome lá em cima (<i>Novo Atalho</i>) &gt; <b>Renomear</b> e escreva <b>GiroAuto</b>. É o nome que você vai falar para a Siri.</li>
        <li>Toque em <b>Adicionar Ação</b>, pesquise <b>Ditar Texto</b> e toque nela. Se aparecer a opção de idioma, deixe <b>Português (Brasil)</b>.</li>
        <li>Na barra de pesquisa de baixo, pesquise <b>Obter Conteúdo do URL</b> e toque nela. Toque no campo azul <i>URL</i>, apague e <b>cole o seu link</b> (copiado acima).</li>
        <li>Ainda nessa ação, toque na setinha <b>&gt;</b> (Mostrar Mais): mude <b>Método</b> para <b>POST</b>; em <b>Corpo da Solicitação</b> escolha <b>Formulário</b>; toque em <b>Adicionar novo campo</b> &gt; <b>Texto</b>; em <i>Chave</i> escreva <code>texto</code> e em <i>Texto</i> toque e escolha a variável <b>Texto Ditado</b>.</li>
        <li>Pesquise <b>Falar Texto</b> e toque nela (ela fala o <i>Conteúdo do URL</i>, que é a resposta do GiroAuto). Toque em <b>OK</b>.</li>
        <li>Teste tocando no atalho. Na primeira vez o iPhone pede permissão para acessar <i>giroauto.onrender.com</i>: toque em <b>Permitir Sempre</b>.</li>
        <li>Pronto: diga <b>"E aí Siri, GiroAuto"</b>, espere o sinal e fale o comando (ex.: <i>"o Jetta preto está no pátio"</i>). A Siri responde o que foi feito.</li>
      </ol>
      <div class="f"><label for="vz-tst">Testar a chave (sem o iPhone)</label><div class="obrow"><input id="vz-tst" placeholder="Ex.: a conta de energia foi paga"><button class="btn sm" type="button" id="vz-tstb">Testar</button></div><span class="hint" id="vz-tstr"></span></div>
      <p class="note">Atenção: o teste executa o comando de verdade.</p>`;
    };
    const bindSiri = () => {
      if ($('#vz-linkc')) $('#vz-linkc').onclick = copiar('#vz-link');
      if ($('#vz-tstb')) $('#vz-tstb').onclick = async () => {
        const t = $('#vz-tst').value.trim(); if (!t) return;
        $('#vz-tstr').textContent = 'Enviando…';
        try { const r = await fetch($('#vz-link').value, { method: 'POST', body: new URLSearchParams({ texto: t }) }); $('#vz-tstr').textContent = `A Siri falaria: "${await r.text()}"`; } catch (e) { $('#vz-tstr').textContent = e.message; }
      };
    };
    col.insertAdjacentHTML('beforeend', `<div class="panel" id="cfgVoz"><h2>Comandos de voz</h2>
      <p class="lead">Use o botão 🎤 (no menu ou no canto da tela do celular) para falar o que aconteceu; o GiroAuto atualiza depois de você confirmar. Para usar pela <b>Siri</b> ou pela <b>Alexa</b>, gere uma chave para cada aparelho: ela age com as permissões do seu usuário e pode ser desativada quando quiser.</p>
      ${st.chaves.length ? `<div class="cfields">${st.chaves.map((k) => `<div class="cf"><span class="k">${esc(k.nome)}<br><span class="sub">criada em ${fmtDate(k.created_at)}${k.usado_em ? ` · usada em ${fmtDate(k.usado_em)}` : ' · ainda não usada'}</span></span><span></span><span><button class="btn sm ghost danger" type="button" data-vzdel="${k.id}">Desativar</button></span></div>`).join('')}</div>` : ''}
      <div id="vz-cfg"></div>
      <div class="btnrow" style="margin-top:8px"><button class="btn" type="button" id="vz-gen">Configurar a Siri (iPhone)</button><button class="btn" type="button" id="vz-alexa">Configurar a Alexa</button></div></div>`);
    $('#vz-gen').onclick = async () => {
      const r = await api('POST', '/api/voz/chave', { nome: 'Siri' });
      $('#vz-cfg').innerHTML = `<div class="okbox" style="margin-top:10px">Chave da Siri criada. O link abaixo já tem a chave: ele só aparece agora, então monte o atalho em seguida (ou gere outro depois).</div>${passosSiri(r.chave)}`;
      bindSiri();
    };
    $('#vz-alexa').onclick = async () => {
      const r = await api('POST', '/api/voz/alexa', {});
      $('#vz-cfg').innerHTML = `<div class="okbox" style="margin-top:10px">Pacote da skill pronto, já com a sua chave. Ele só aparece agora: faça os passos abaixo em seguida (ou gere de novo depois).</div>
        <ol class="note vzpassos">
          <li>Entre em <a class="link" href="https://developer.amazon.com/alexa/console/ask" target="_blank" rel="noopener">developer.amazon.com/alexa/console/ask</a> com a <b>mesma conta Amazon do seu Echo</b> (crie a conta de desenvolvedor, é grátis).</li>
          <li><b>Create Skill</b>: nome <b>GiroAuto</b>, idioma <b>Portuguese (BR)</b>, tipo <b>Other &gt; Custom</b>, hospedagem <b>Alexa-hosted (Node.js)</b>, modelo <b>Start from Scratch</b>.</li>
          <li>Em <b>Build &gt; Interaction Model &gt; JSON Editor</b>, apague tudo, cole o <b>Modelo</b> abaixo, clique <b>Save</b> e depois <b>Build skill</b>.</li>
          <li>Na aba <b>Code</b>, abra <code>lambda/index.js</code>, apague tudo, cole o <b>Código</b> abaixo e clique <b>Deploy</b>.</li>
          <li>Na aba <b>Test</b>, mude "Off" para <b>Development</b>. Pronto: nos Echo dessa conta, diga <b>"Alexa, abrir ${esc(r.invocacao)}"</b> e fale o comando, ou direto: <b>"Alexa, pede para o ${esc(r.invocacao)} anotar que o Jetta preto está no pátio"</b>.</li>
        </ol>
        <div class="f"><label for="vz-am">Modelo (JSON Editor)</label><textarea id="vz-am" class="vzcode" rows="6" readonly>${esc(r.modelo)}</textarea><button class="btn sm" type="button" id="vz-amc" style="margin-top:4px">Copiar modelo</button></div>
        <div class="f" style="margin-top:8px"><label for="vz-ac">Código (lambda/index.js)</label><textarea id="vz-ac" class="vzcode" rows="6" readonly>${esc(r.codigo)}</textarea><button class="btn sm" type="button" id="vz-acc" style="margin-top:4px">Copiar código</button></div>
        <p class="note">Não precisa publicar a skill na loja da Amazon: em modo Development ela funciona nos aparelhos da sua conta.</p>`;
      $('#vz-amc').onclick = copiar('#vz-am'); $('#vz-acc').onclick = copiar('#vz-ac');
    };
    $$('[data-vzdel]').forEach((b) => { b.onclick = () => confirmBox('Desativar esta chave?', 'O assistente configurado com ela para de funcionar.', 'Desativar', async () => { await api('DELETE', `/api/voz/chave?id=${b.dataset.vzdel}`); toast('Chave desativada'); $('#cfgVoz').remove(); vozConfigPanel(); }, true); });
  }

  /* ======================= Menu em grupos e barra inferior no celular (v2.19) ======================= */
  const GRUPOS = [
    ['', ['guia']],
    ['Vender', ['estoque', 'crm', 'republicacao', 'campanhas', 'a:/fotos', 'a:/repasse/']],
    ['Acompanhar', ['painel', 'gestao']],
    ['Documentos', ['contratos']],
    ['Loja', ['equipe', 'config', 'dev']],
  ];
  function agruparMenu() {
    const nav = $('.nav'); if (!nav) return;
    const item = (k) => (k.startsWith('a:') ? nav.querySelector(`a[href="${k.slice(2)}"]`) : nav.querySelector(`:scope > [data-view="${k}"]`));
    const itens = [...nav.querySelectorAll(':scope > button, :scope > a')];
    const assin = itens.map((e) => e.dataset.view || e.getAttribute('href')).join('|');
    if (nav.dataset.grp === assin) return;
    nav.querySelectorAll(':scope > .nav-g').forEach((h) => h.remove());
    const usados = new Set();
    for (const [nome, chaves] of GRUPOS) {
      const els = chaves.map(item).filter(Boolean);
      if (!els.length) continue;
      if (nome) { const h = document.createElement('div'); h.className = 'nav-g'; h.textContent = nome; nav.appendChild(h); }
      els.forEach((e) => { nav.appendChild(e); usados.add(e); });
    }
    itens.filter((e) => !usados.has(e)).forEach((e) => nav.appendChild(e));
    nav.dataset.grp = [...nav.querySelectorAll(':scope > button, :scope > a')].map((e) => e.dataset.view || e.getAttribute('href')).join('|');
  }
  function barraInferior() {
    if ($('#bnav')) return;
    const ic = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">${p}</svg>`;
    const b = [
      ['estoque', 'Estoque', ic('<path d="M3 13l2-5a2 2 0 0 1 2-1.4h10A2 2 0 0 1 19 8l2 5v4h-2"/><path d="M5 17H3v-4h18"/><circle cx="7.5" cy="17" r="1.8"/><circle cx="16.5" cy="17" r="1.8"/>')],
      podeCrm() ? ['crm', 'CRM', ic('<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/>')] : null,
      can('gestao') ? ['painel', 'Painel', ic('<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>')] : null,
    ].filter(Boolean);
    document.body.insertAdjacentHTML('beforeend', `<nav class="bnav" id="bnav" aria-label="Atalhos">${b.map(([v, l, s]) => `<button type="button" data-bv="${v}">${s}<span>${l}</span></button>`).join('')}<button type="button" id="bnavMais">${ic('<path d="M4 6h16M4 12h16M4 18h16"/>')}<span>Mais</span></button></nav>`);
    $$('[data-bv]').forEach((x) => { x.onclick = () => { document.body.classList.remove('menu-aberto'); if (location.hash === '#' + x.dataset.bv) X.route(); else location.hash = x.dataset.bv; }; });
    $('#bnavMais').onclick = () => document.body.classList.toggle('menu-aberto');
    // escolher qualquer item do menu fecha o menu do celular
    $('.side')?.addEventListener('click', (e) => { if (e.target.closest('.nav button, .nav a')) document.body.classList.remove('menu-aberto'); });
  }

  /* ======================= Avisos de lead novo no celular (Web Push, v2.19) ======================= */
  const b64 = (s) => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
  async function pushBanner() {
    if (!$('.head') || $('#pushBox')) return;
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const instalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    const dispensado = (() => { try { return localStorage.getItem('push-dispensado') === '1'; } catch { return false; } })();
    const pode = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    const box = (html) => { $('.head')?.insertAdjacentHTML('afterend', `<div class="infobox push-box" id="pushBox">${html}</div>`); };
    if (!pode) { if (iOS && !instalado && !dispensado) { box('🔔 Para receber aviso de lead novo no iPhone, instale o GiroAuto: no Safari, toque em <b>Compartilhar → Adicionar à Tela de Início</b> e abra por lá. <button class="linkbtn" type="button" id="pushNao">Agora não</button>'); $('#pushNao').onclick = () => { try { localStorage.setItem('push-dispensado', '1'); } catch {} $('#pushBox').remove(); }; } return; }
    const reg = await navigator.serviceWorker.ready.catch(() => null); if (!reg) return;
    const sub = await reg.pushManager.getSubscription();
    if (sub) {
      box('🔔 Avisos de lead novo ativados neste aparelho. <button class="linkbtn" type="button" id="pushTeste">Testar</button> · <button class="linkbtn" type="button" id="pushSair">Desativar</button>');
      $('#pushTeste').onclick = async () => { const r = await api('POST', '/api/push/teste').catch((e) => ({ erro: e.message })); toast(r.enviados ? 'Aviso de teste enviado.' : `Não foi possível enviar${r.erro ? ': ' + r.erro : ''}.`); };
      $('#pushSair').onclick = async () => { await api('POST', '/api/push/sair', { endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe().catch(() => {}); $('#pushBox').remove(); toast('Avisos desativados neste aparelho.'); };
      return;
    }
    if (dispensado || Notification.permission === 'denied') return;
    box('🔔 Receba um aviso no celular (ou no computador) quando chegar lead novo. <button class="btn sm primary" type="button" id="pushSim">Ativar avisos neste aparelho</button> <button class="linkbtn" type="button" id="pushNao">Agora não</button>');
    $('#pushNao').onclick = () => { try { localStorage.setItem('push-dispensado', '1'); } catch {} $('#pushBox').remove(); };
    $('#pushSim').onclick = async () => {
      try {
        if (await Notification.requestPermission() !== 'granted') throw new Error('Permissão de notificação negada no navegador.');
        const { publicKey } = await api('GET', '/api/push/chave');
        const s = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
        await api('POST', '/api/push/assinar', { subscription: s.toJSON() });
        await api('POST', '/api/push/teste').catch(() => {});
        $('#pushBox').remove(); pushBanner(); toast('Pronto: avisos de lead novo ativados neste aparelho.');
      } catch (e) { toast(e.message, 7000); }
    };
  }

  /* ======================= Estoque: ações em lote (v2.19) ======================= */
  const LOTE = new Set();
  function loteEstoque() {
    $$('.list .row').forEach((r) => {
      const id = Number(r.querySelector('[data-id]')?.dataset.id);
      if (!id || r.querySelector('.lote-ck')) return;
      r.dataset.loterow = id;
      r.querySelector('.thumb')?.insertAdjacentHTML('afterbegin', `<label class="lote-ck" title="Selecionar para ações em lote"><input type="checkbox" data-lote="${id}" ${LOTE.has(id) ? 'checked' : ''}></label>`);
    });
    $$('[data-lote]').forEach((c) => { c.onclick = (e) => e.stopPropagation(); c.onchange = () => { const id = Number(c.dataset.lote); if (c.checked) LOTE.add(id); else LOTE.delete(id); barraLote(); }; });
    barraLote();
  }
  function barraLote() {
    const vs = (S.vehicles || []).filter((v) => LOTE.has(v.id));
    let bar = $('#loteBar');
    if (!vs.length || S.view !== 'estoque') { bar?.remove(); return; }
    if (!bar) { document.body.insertAdjacentHTML('beforeend', '<div id="loteBar" class="lote-bar" role="toolbar" aria-label="Ações em lote"></div>'); bar = $('#loteBar'); }
    const n = (f) => vs.filter(f).length;
    const acoes = [
      can('cadastrar') && ['pronto', `Marcar como pronto (${n((v) => v.status === 'rascunho')})`, (v) => v.status === 'rascunho'],
      can('publicar') && ['republicar', `Republicar (${n((v) => v.status === 'publicado' && v.pode_republicar)})`, (v) => v.status === 'publicado' && v.pode_republicar],
      can('cadastrar') && ['arte', `Gerar arte (${n((v) => v.status !== 'vendido')})`, (v) => v.status !== 'vendido'],
      can('vender') && ['vendido', `Marcar vendido (${n((v) => v.status !== 'vendido' && v.status !== 'avaliacao')})`, (v) => v.status !== 'vendido' && v.status !== 'avaliacao'],
    ].filter(Boolean);
    bar.innerHTML = `<b>${vs.length} selecionado(s)</b>${acoes.map(([k, l, f]) => `<button class="btn sm" type="button" data-loteact="${k}" ${n(f) ? '' : 'disabled'}>${l}</button>`).join('')}<button class="btn sm ghost" type="button" id="loteLimpar">Limpar</button>`;
    $('#loteLimpar').onclick = () => { LOTE.clear(); $$('[data-lote]').forEach((c) => { c.checked = false; }); barraLote(); };
    $$('[data-loteact]').forEach((b) => {
      b.onclick = async () => {
        const [k, , f] = acoes.find(([x]) => x === b.dataset.loteact);
        const alvo = vs.filter(f);
        const rodar = async () => {
          let ok = 0; const erros = [];
          for (const v of alvo) {
            b.textContent = `Processando ${ok + erros.length + 1}/${alvo.length}…`; b.disabled = true;
            try {
              if (k === 'pronto') await api('POST', `/api/vehicles/${v.id}/ready`);
              if (k === 'republicar') await api('POST', `/api/vehicles/${v.id}/republish`, {});
              if (k === 'arte') await api('POST', `/api/vehicles/${v.id}/arts/regenerate`, { slots: [1] });
              if (k === 'vendido') await api('POST', `/api/vehicles/${v.id}/sold`, {});
              ok++;
            } catch (e) { erros.push(`${v.marca} ${v.modelo}: ${e.message}`); }
          }
          LOTE.clear();
          await X.loadVehicles(); X.render();
          toast(`${ok} de ${alvo.length} feito(s).${erros.length ? ' ' + erros.slice(0, 3).join(' · ') : ''}`, erros.length ? 9000 : 4000);
        };
        if (k === 'vendido') confirmBox(`Marcar ${alvo.length} carro(s) como vendido(s)?`, 'Os anúncios saem do Marketplace e da vitrine. Os dados da venda (cliente, valor, pagamento) você completa depois em cada carro.', 'Marcar vendido', rodar);
        else rodar();
      };
    });
  }

  /* ======================= Busca rápida: Ctrl+K (ou /) e lupa no celular (v2.19) ======================= */
  const semAcento = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  async function buscaRapida() {
    modal(`<h3>Buscar</h3><input id="bq" placeholder="Placa, modelo ou nome do cliente" autocomplete="off" style="font-size:17px">
      <div id="bqr" class="stack" style="gap:4px;margin-top:10px;max-height:60vh;overflow:auto"><p class="sub">Digite ao menos 2 letras. Enter abre o primeiro resultado.</p></div>`);
    const inp = $('#bq'); inp.focus();
    if (!S.vehicles?.length) await X.loadVehicles?.().catch(() => {});
    let leads = null;
    const carregarLeads = async () => { if (leads === null && podeCrm()) leads = await api('GET', '/api/leads').catch(() => []); return leads || []; };
    let primeiro = null;
    const pintar = async () => {
      const t = semAcento(inp.value.trim()); const tp = t.replace(/[^a-z0-9]/g, '');
      if (t.length < 2) { $('#bqr').innerHTML = '<p class="sub">Digite ao menos 2 letras. Enter abre o primeiro resultado.</p>'; primeiro = null; return; }
      const vs = (S.vehicles || []).filter((v) => semAcento(`${v.marca} ${v.modelo} ${v.versao} ${v.ano_modelo}`).includes(t) || (tp.length >= 3 && semAcento(v.placa).replace(/[^a-z0-9]/g, '').includes(tp))).slice(0, 8);
      const ls = (await carregarLeads()).filter((l) => semAcento(`${l.nome} ${l.veiculo || ''} ${l.interesse || ''} ${l.email || ''}`).includes(t) || (tp.length >= 4 && String(l.telefone || '').replace(/\D/g, '').includes(tp))).slice(0, 6);
      if (inp.value.trim() && semAcento(inp.value.trim()) !== t) return;
      const linhas = [
        ...vs.map((v) => ({ html: `<b>${esc(v.marca)} ${esc(v.modelo)}</b> ${esc(v.versao || '')} <span class="sub">${esc(v.placa || '')} · ${esc(v.status)}</span>`, ir: () => { location.hash = 'editar-' + v.id; } })),
        ...ls.map((l) => ({ html: `👤 <b>${esc(l.nome || l.telefone || 'Lead')}</b> <span class="sub">${esc(l.telefone || '')}${l.veiculo ? ' · ' + esc(l.veiculo) : ''}</span>`, ir: () => leadModal(l.id) })),
      ];
      primeiro = linhas[0] || null;
      $('#bqr').innerHTML = linhas.length ? linhas.map((x, i) => `<button class="rgrow" type="button" data-bqi="${i}" style="text-align:left;cursor:pointer;grid-template-columns:1fr">${x.html}</button>`).join('') : '<p class="sub">Nada encontrado.</p>';
      $$('[data-bqi]').forEach((b) => { b.onclick = () => { closeModal(); linhas[Number(b.dataset.bqi)].ir(); }; });
    };
    let tm; inp.oninput = () => { clearTimeout(tm); tm = setTimeout(pintar, 120); };
    inp.onkeydown = (e) => { if (e.key === 'Enter' && primeiro) { e.preventDefault(); closeModal(); primeiro.ir(); } };
  }
  X.buscaRapida = buscaRapida;
  if (!X._buscaBind) {
    X._buscaBind = true;
    document.addEventListener('keydown', (e) => {
      if (!S.me) return;
      const digitando = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable;
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !digitando)) { e.preventDefault(); buscaRapida(); }
    });
  }
  function botaoBusca() {
    if ($('#buscaBtn')) return;
    $('.side .brand')?.insertAdjacentHTML('afterend', '<button class="busca-btn" id="buscaBtn" type="button" title="Buscar carro ou cliente (Ctrl+K)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><span>Buscar</span><kbd>Ctrl K</kbd></button>');
    $('#buscaBtn').onclick = () => buscaRapida();
  }

  /* ======================= Navegação e app instalável ======================= */
  function navSetup() {
    const nav = $('.nav'); if (!nav || $('[data-view="gestao"]')) return;
    const cfg = nav.querySelector('[data-view="config"]');
    if (S.me.store.logo_file && !$('#storeLogo')) $('.side-foot .store')?.insertAdjacentHTML('beforebegin', `<img id="storeLogo" class="store-logo" src="/media/${esc(S.me.store.logo_file)}" alt="${esc(S.me.store.name)}">`);
    if (podeCrm()) nav.querySelector('[data-view="republicacao"]')?.insertAdjacentHTML('beforebegin', '<button data-view="crm"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1"/></svg>CRM<span class="count" id="c-crm"></span></button>');
    if (can('gestao')) nav.querySelector('[data-view="estoque"]')?.insertAdjacentHTML('beforebegin', '<button data-view="painel"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/></svg>Painel</button>');
    cfg.insertAdjacentHTML('beforebegin', `
      ${can('vender') || can('cadastrar') || can('gestao') ? '<button data-view="contratos"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/></svg>Contratos</button>' : ''}
      <button data-view="gestao"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M8 4v16"/></svg>Gestão</button>

      ${owner() ? '<button data-view="equipe"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0"/><circle cx="17" cy="9" r="2.5"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/></svg>Equipe</button>' : ''}`);
    // v2.17: GiroAuto Repasse (serviço próprio, com login próprio) em /repasse/. Por ora só para o administrador.
    if (S.me.user.is_admin && !nav.querySelector('a[href="/repasse/"]')) nav.querySelector('a.nav-link[href="/fotos"]')?.insertAdjacentHTML('afterend', '<a class="nav-link" href="/repasse/" title="Anúncios de repasse dos grupos do WhatsApp"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 8h13l-3-3M20 16H7l3 3"/></svg>Repasse</a>');
    if (S.me.user.is_admin) cfg.insertAdjacentHTML('afterend', '<button data-view="dev"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16"/></svg>Desenvolvedor</button>');
    if (!$('#fbLink')) $('.side-foot .store')?.insertAdjacentHTML('beforebegin', '<button class="btn ghost sm" id="fbLink" type="button" title="Informar erros e sugerir melhorias">💬 Sugestões e erros</button>');
    if ($('#fbLink')) $('#fbLink').onclick = () => feedbackModal();
    $$('.nav [data-view="gestao"], .nav [data-view="resultados"], .nav [data-view="equipe"], .nav [data-view="painel"], .nav [data-view="dev"], .nav [data-view="contratos"], .nav [data-view="crm"]').forEach((b) => b.addEventListener('click', () => { if (b.dataset.view === 'contratos') { KT.modo = 'lista'; KT.ed = null; KT.me = null; KT.preVehicle = null; } if (location.hash === '#' + b.dataset.view) X.route(); else location.hash = b.dataset.view; }));
    // Esconde o que o vendedor não pode usar
    if (!can('campanhas')) nav.querySelector('[data-view="campanhas"]')?.setAttribute('hidden', '');
    if (!can('cadastrar')) nav.querySelector('[data-view="novo"]')?.setAttribute('hidden', '');
  }

  X.after = (view) => {
    navSetup();
    barraInferior();
    botaoBusca();
    setTimeout(agruparMenu, 0); // depois dos itens que outros módulos acrescentam (ex.: Primeiros passos)
    crBadge();
    vozFab();
    const atual = view === 'novo' || view === 'importar' || view === 'rapido' ? 'estoque' : view === 'resultados' ? 'gestao' : view;
    $$('.nav button').forEach((b) => { if (b.dataset.view === atual) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    $$('[data-bv]').forEach((b) => { if (b.dataset.bv === atual) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    if (view === 'novo') enhanceForm();
    if (view === 'estoque') { enhanceStock(); loteEstoque(); } else $('#loteBar')?.remove();
    if (view === 'crm' && podeCrm()) setTimeout(() => pushBanner().catch(() => {}), 300);
    if (view === 'config') enhanceConfig();
  };

  // App instalável (PWA)
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); X.installEvt = e; });
  if ('serviceWorker' in navigator) window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
})();
