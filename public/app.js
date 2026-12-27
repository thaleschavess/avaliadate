'use strict';
const app = document.getElementById('app');
const tabs = document.getElementById('tabs');
let eu = null;

// Avaliação completa em seções. estrelas: [campo, rótulo]; simnao: [campo, rótulo].
// Só a nota geral é obrigatória; o resto pode pular o que não se aplica.
const SECOES = [
  { titulo: 'Aparência e primeira impressão', beleza: true,
    estrelas: [['estilo','Estilo e roupa'],['higieneCheiro','Higiene e cheiro'],['sorriso','Sorriso'],['energiaPresenca','Energia e presença']],
    simnao: [['igualFoto','É igual à foto']] },
  { titulo: 'Conversa e conexão',
    estrelas: [['bomPapo','Bom papo'],['carisma','Carisma'],['humor','Humor'],['sabeEscutar','Sabe escutar'],['inteligencia','Inteligência e assuntos'],['quimica','Química'],['conversaFluiu','Conversa fluiu'],['normalidade','Índice de normalidade'],['chato','Chato (mais estrela = mais chato)']],
    simnao: [['falouSoDeSi','Falou só de si'],['falouMalDoEx','Falou mal do ex']] },
  { titulo: 'Comportamento e respeito',
    estrelas: [['pontualidade','Pontualidade'],['gentileza','Gentileza'],['segurancaConforto','Me fez sentir seguro(a) e confortável'],['educacaoMesa','Educação à mesa']],
    simnao: [['abriuPorta','Abriu a porta'],['respeitouLimites','Respeitou meus limites'],['ficouNoCelular','Ficou no celular'],['gentilComAtendimento','Gentil com quem atendeu'],['insistiu','Insistiu ou forçou algo'],['ciume','Teve ciúme no date']] },
  { titulo: 'O date em si',
    estrelas: [['possibilidadeFuturo','Possibilidade de futuro'],['escolhaLugar','Escolha do lugar'],['criatividade','Criatividade do programa'],['duracao','Duração do date'],['vontadeRepetir','Vontade de repetir'],['recomendaria','Recomendaria pra um amigo(a)']],
    simnao: [['chegouNoHorario','Chegou no horário'],['pagouOuDividiu','Pagou ou dividiu a conta'],['dariaOutroDate','Daria outro date']] },
  { titulo: 'Antes e depois',
    estrelas: [['comunicacaoAntes','Comunicação antes do date'],['respondeuDepois','Respondeu depois']],
    simnao: [['confirmouEncontro','Confirmou o encontro'],['mandouMensagemDepois','Mandou mensagem depois do date'],['cancelouRemarcou','Cancelou ou remarcou em cima da hora']] },
  { titulo: 'Pet 🐾', pet: true,
    estrelas: [['gostaAnimais','Gosta de animais'],['trataPet','Como trata o pet (carinho e cuidado)']],
    simnao: [['petParticipou','O pet participou do date'],['petBonzinho','O pet é bonzinho e tranquilo'],['falouDoPet','Falou do pet o date inteiro'],['topaDateComPet','Topa date com pet junto'],['alergiaPet','Tem alergia a pet']],
    semPetEstrelas: ['gostaAnimais'], semPetSimnao: ['topaDateComPet','alergiaPet'] },
  { titulo: 'Sinais de alerta', alerta: true,
    estrelas: [],
    simnao: [['bebeuDemais','Bebeu demais'],['atrasouMuito','Atrasou muito'],['foiGrosso','Foi grosso(a)'],['mentiu','Mentiu em algo'],['pressaIrEmbora','Tava com pressa pra ir embora'],['sumiuDepois','Sumiu depois']] },
];

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(path, opts = {}) {
  const r = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.erro || 'Algo deu errado.');
  return data;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });

function estrelas(nota) {
  if (nota == null) return '<span class="estrelas">☆☆☆☆☆</span> sem avaliações ainda';
  const cheias = Math.round(nota);
  return `<span class="estrelas">${'★'.repeat(cheias)}${'☆'.repeat(5 - cheias)}</span> ${nota.toFixed(1).replace('.', ',')}`;
}
function statsHtml(p) {
  const s = p.stats;
  // Médias e históricos agrupados por seção, só com o que já foi respondido.
  // Sinais de alerta só aparecem quando aconteceram alguma vez.
  const secoes = SECOES.map(sec => {
    const cats = sec.estrelas
      .filter(([k]) => s.categorias[k] != null)
      .map(([k, nome]) => `<div>${nome} <b>${s.categorias[k].toFixed(1).replace('.', ',')} ★</b></div>`).join('');
    const comps = sec.simnao
      .filter(([k]) => s.comportamentos[k] && s.comportamentos[k].total > 0 && (!sec.alerta || s.comportamentos[k].sim > 0))
      .map(([k, nome]) => {
        const c = s.comportamentos[k];
        return `<div>${nome} — ${c.sim} de ${c.total} ${c.total === 1 ? 'date' : 'dates'}</div>`;
      }).join('');
    if (!cats && !comps) return '';
    return `<details class="secao-perfil"><summary>${sec.titulo}</summary>
      ${cats ? `<div class="cats">${cats}</div>` : ''}
      ${comps ? `<div class="comp">${comps}</div>` : ''}</details>`;
  }).join('');
  // Destaques do perfil, logo no topo: bom papo, beleza, possibilidade de
  // futuro e quantos dates a pessoa já deu. O resto fica nas seções abaixo.
  const mediaEstrela = v => v == null ? '—' : v.toFixed(1).replace('.', ',') + ' ★';
  const semMedia = v => v == null ? '<small>sem média ainda</small>' : '';
  return `
    <div class="nota">${estrelas(s.notaMedia)} <span style="color:var(--muted);font-weight:600">nota média</span></div>
    <div class="destaques">
      <div class="destaque"><span class="destaque-rotulo">💬 Bom papo</span><b>${mediaEstrela(s.categorias.bomPapo)}</b>${semMedia(s.categorias.bomPapo)}</div>
      <div class="destaque"><span class="destaque-rotulo">✨ Beleza</span><b>${s.belezaMedia == null ? '—' : s.belezaMedia + '%'}</b>${semMedia(s.belezaMedia)}
        <div class="barra"><i style="width:${s.belezaMedia || 0}%"></i></div></div>
      <div class="destaque"><span class="destaque-rotulo">🔮 Possibilidade de futuro</span><b>${mediaEstrela(s.categorias.possibilidadeFuturo)}</b>${semMedia(s.categorias.possibilidadeFuturo)}</div>
      <div class="destaque"><span class="destaque-rotulo">📅 Dates no app</span><b>${s.datesCount}</b><small>${s.datesCount === 1 ? 'date já deu' : 'dates já deu'}</small></div>
    </div>
    ${secoes}`;
}
function fotoHtml(p) {
  return p.foto
    ? `<img class="foto" src="${esc(p.foto)}" alt="Foto de ${esc(p.nome)}">`
    : `<div class="foto sem-foto">${esc((p.nome || '?')[0].toUpperCase())}</div>`;
}
const PET_ROTULO = { cachorro: ['🐶','um cachorro'], gato: ['🐱','um gato'], outro: ['🐾','um pet'] };
function petHtml(p) {
  if (!p.pet || !p.pet.tem) return '';
  const [icone, rotulo] = PET_ROTULO[p.pet.tipo] || PET_ROTULO.outro;
  return `<div class="pet">${icone} Tem ${rotulo}: <b>${esc(p.pet.nome)}</b>${p.pet.frase ? ` — ${esc(p.pet.frase)}` : ''}</div>`;
}
function perfilCard(p, botoes = '') {
  return `<div class="card">${fotoHtml(p)}
    <div class="nome">${esc(p.nome)}, ${p.idade}</div>
    <div class="meta">${esc(p.cidade || '')}</div>
    ${p.bio ? `<p class="bio">${esc(p.bio)}</p>` : ''}
    ${petHtml(p)}
    ${statsHtml(p)}${botoes}</div>`;
}
// Campos de pet dos formulários (cadastro e editar perfil).
function petCamposHtml(pet) {
  const tem = !!(pet && pet.tem);
  return `
    <label>Tem pet?</label>
    <select name="petTem" id="petTem">
      <option value="0" ${tem ? '' : 'selected'}>Não tenho pet</option>
      <option value="1" ${tem ? 'selected' : ''}>Tenho pet 🐾</option>
    </select>
    <div id="petDetalhes" ${tem ? '' : 'hidden'}>
      <label>Tipo do pet</label>
      <select name="petTipo">
        <option value="cachorro" ${tem && pet.tipo === 'cachorro' ? 'selected' : ''}>Cachorro 🐶</option>
        <option value="gato" ${tem && pet.tipo === 'gato' ? 'selected' : ''}>Gato 🐱</option>
        <option value="outro" ${tem && pet.tipo === 'outro' ? 'selected' : ''}>Outro 🐾</option>
      </select>
      <label>Nome do pet</label><input name="petNome" maxlength="40" value="${tem ? esc(pet.nome) : ''}" placeholder="Ex.: Rex">
      <label>Uma frase sobre ele (opcional)</label><input name="petFrase" maxlength="120" value="${tem ? esc(pet.frase || '') : ''}" placeholder="Ex.: Ama parque e odeia banho">
    </div>`;
}
function ligarPetCampos() {
  const sel = document.getElementById('petTem');
  if (sel) sel.onchange = () => { document.getElementById('petDetalhes').hidden = sel.value !== '1'; };
}
function lerPet(f) {
  if (f.get('petTem') !== '1') return { tem: false };
  return { tem: true, tipo: f.get('petTipo'), nome: (f.get('petNome') || '').trim(), frase: (f.get('petFrase') || '').trim() };
}

// ---------- Telas de entrada ----------
function telaEntrada(modo = 'cadastro', erro = '') {
  tabs.hidden = true;
  const cadastro = modo === 'cadastro';
  app.innerHTML = `
    <h1>O date acabou.<br>Agora avalia. ⭐</h1>
    <p class="sub">No <b>AvaliaDate</b>, por Thales Chaves, as pessoas se avaliam com estrelas depois do encontro, igual no Uber. No perfil de cada um, o que mais importa aparece logo de cara: <b>bom papo</b>, <b>beleza</b>, <b>possibilidade de futuro</b> e <b>quantos dates a pessoa já deu</b> — e ainda tem conversa, comportamento, o pet da pessoa e até sinais de alerta. Por hora é tudo grátis.</p>
    ${erro ? `<div class="erro">${esc(erro)}</div>` : ''}
    <form id="form" class="card">
      ${cadastro ? `
        <label>Nome</label><input name="nome" required maxlength="60" autocomplete="name">
        <label>Idade (só 18+)</label><input name="idade" type="number" min="18" max="120" required>
        <label>Cidade</label><input name="cidade" maxlength="60">
        <label>Sobre ti</label><textarea name="bio" rows="3" maxlength="500" placeholder="Conta um pouco de ti..."></textarea>
        <label>Foto (opcional)</label><input name="foto" type="file" accept="image/*">
        ${petCamposHtml(null)}
      ` : ''}
      <label>E-mail</label><input name="email" type="email" required autocomplete="email">
      <label>Senha</label><input name="senha" type="password" required minlength="6" autocomplete="${cadastro ? 'new-password' : 'current-password'}">
      <button class="btn">${cadastro ? 'Criar meu perfil grátis' : 'Entrar'}</button>
    </form>
    <p style="text-align:center">${cadastro ? 'Já tem perfil?' : 'Ainda não tem perfil?'}
      <button class="link" id="trocar">${cadastro ? 'Entrar' : 'Criar perfil'}</button></p>`;
  ligarPetCampos();
  document.getElementById('trocar').onclick = () => telaEntrada(cadastro ? 'login' : 'cadastro');
  document.getElementById('form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    try {
      if (cadastro) {
        const foto = f.get('foto');
        const fotoDataUrl = foto && foto.size ? await fotoReduzida(foto) : null;
        await post('/api/cadastro', { nome: f.get('nome'), idade: f.get('idade'), cidade: f.get('cidade'), bio: f.get('bio'), email: f.get('email'), senha: f.get('senha'), fotoDataUrl, pet: lerPet(f) });
      } else {
        await post('/api/login', { email: f.get('email'), senha: f.get('senha') });
      }
      iniciar();
    } catch (err) { telaEntrada(modo, err.message); }
  };
}
function fotoReduzida(file) {
  return new Promise(resolve => {
    const img = new Image();
    img.onload = () => {
      const max = 800, esc2 = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = img.width * esc2; c.height = img.height * esc2;
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => resolve(null);
    img.src = URL.createObjectURL(file);
  });
}

// ---------- Descobrir ----------
async function telaDescobrir() {
  marcarTab('descobrir');
  app.innerHTML = '<p class="vazio">Carregando perfis...</p>';
  const { perfis } = await api('/api/descobrir');
  if (!perfis.length) {
    app.innerHTML = '<div class="vazio"><h2>Ninguém novo por aqui</h2><p>Chama mais gente pro AvaliaDate. Quando alguém se cadastrar, aparece aqui.</p></div>';
    return;
  }
  const p = perfis[0];
  app.innerHTML = perfilCard(p, `
    <div class="acoes">
      <button class="btn-nao" id="passar">✕ Passar</button>
      <button class="btn-sim" id="curtir">♥ Curtir</button>
    </div>
    <div style="text-align:center;margin-top:8px">
      <button class="mini" id="denunciar">Denunciar</button> ·
      <button class="mini" id="bloquear">Bloquear</button>
    </div>`);
  const swipe = async gostou => {
    const r = await post('/api/curtir', { paraId: p.id, gostou });
    if (r.match) alert(`Deu match com ${p.nome}! Vai em Matches pra registrar o date e avaliar depois.`);
    telaDescobrir();
  };
  document.getElementById('curtir').onclick = () => swipe(true);
  document.getElementById('passar').onclick = () => swipe(false);
  document.getElementById('bloquear').onclick = async () => { await post('/api/bloquear', { paraId: p.id }); telaDescobrir(); };
  document.getElementById('denunciar').onclick = async () => {
    const motivo = prompt('Qual o motivo da denúncia?');
    if (motivo !== null) { await post('/api/denunciar', { paraId: p.id, motivo }); alert('Denúncia registrada. Obrigado.'); }
  };
}

// ---------- Matches e avaliação ----------
async function telaMatches() {
  marcarTab('matches');
  app.innerHTML = '<p class="vazio">Carregando matches...</p>';
  const { matches } = await api('/api/matches');
  if (!matches.length) {
    app.innerHTML = '<div class="vazio"><h2>Sem matches ainda</h2><p>Curte alguém em Descobrir. Se a pessoa também te curtir, dá match e vocês podem registrar o date pra se avaliar.</p></div>';
    return;
  }
  app.innerHTML = '<h1>Teus matches</h1>' + matches.map((m, i) => `
    <div class="card">
      <div class="match-linha">
        ${m.perfil.foto ? `<img class="match-foto" src="${esc(m.perfil.foto)}" alt="">` : `<div class="match-foto sem-foto" style="font-size:28px">${esc(m.perfil.nome[0].toUpperCase())}</div>`}
        <div><div style="font-weight:800;font-size:19px">${esc(m.perfil.nome)}, ${m.perfil.idade}</div>
        <div class="meta">${estrelas(m.perfil.stats.notaMedia)} · ${m.perfil.stats.datesCount} dates no app</div>
        ${petHtml(m.perfil)}</div>
      </div>
      ${m.dates.map(d => `<p style="margin-top:12px">📅 Date em ${esc(d.quando)} —
        ${d.euAvaliei ? '<b>tu já avaliou ✓</b>' : `<button class="link" data-avaliar="${d.id}" data-nome="${esc(m.perfil.nome)}" data-tem-pet="${m.perfil.pet && m.perfil.pet.tem ? 1 : 0}">Avaliar esse date ⭐</button>`}
        ${d.outroAvaliou ? '· a pessoa já te avaliou' : ''}</p>`).join('')}
      <button class="btn-claro" data-date="${m.perfil.id}">Registrar um date com ${esc(m.perfil.nome.split(' ')[0])}</button>
      <div style="text-align:center"><button class="mini" data-bloquear="${m.perfil.id}">Bloquear</button></div>
    </div>`).join('');
  app.querySelectorAll('[data-date]').forEach(b => b.onclick = async () => {
    await post('/api/dates', { paraId: b.dataset.date });
    telaMatches();
  });
  app.querySelectorAll('[data-bloquear]').forEach(b => b.onclick = async () => {
    await post('/api/bloquear', { paraId: b.dataset.bloquear });
    telaMatches();
  });
  app.querySelectorAll('[data-avaliar]').forEach(b => b.onclick = () => telaAvaliar(b.dataset.avaliar, b.dataset.nome, b.dataset.temPet === '1'));
}

function telaAvaliar(dateId, nome, temPet) {
  const notas = { notaGeral: 0 };
  const comps = {};
  let belezaMexida = false;
  const linhaEstrelas = (campo, rotulo) => `
    <div class="linha"><span>${rotulo}</span>
      <span class="stars" data-campo="${campo}">${[1,2,3,4,5].map(n => `<button type="button" data-n="${n}" aria-label="${n} estrelas">★</button>`).join('')}</span></div>`;
  const linhaSimNao = (campo, rotulo) => `
    <div class="linha"><span>${rotulo}?</span>
      <span class="simnao" data-comp="${campo}"><button type="button" data-v="1">Sim</button><button type="button" data-v="0">Não</button></span></div>`;
  app.innerHTML = `
    <h1>Como foi o date com ${esc(nome)}?</h1>
    <p class="sub">Avalia com sinceridade, igual no Uber. Só a nota geral é obrigatória: pula o que não se aplica. As médias aparecem no perfil da pessoa.</p>
    <form id="form" class="card avaliar">
      ${linhaEstrelas('notaGeral', '<b>Nota geral</b>')}
      ${SECOES.map((sec, i) => {
        // Se a pessoa não tem pet, a seção Pet fica menor: só o que ainda faz sentido.
        const estrelasSec = sec.pet && !temPet ? sec.estrelas.filter(([k]) => sec.semPetEstrelas.includes(k)) : sec.estrelas;
        const simnaoSec = sec.pet && !temPet ? sec.simnao.filter(([k]) => sec.semPetSimnao.includes(k)) : sec.simnao;
        return `
        <details class="secao" ${i < 2 ? 'open' : ''}>
          <summary>${sec.titulo}</summary>
          ${sec.pet && !temPet ? '<p class="meta">A pessoa não tem pet, então só o básico aqui.</p>' : ''}
          ${sec.beleza ? `<label>Beleza: <span id="belezaValor">50</span>%</label>
            <input type="range" id="beleza" min="0" max="100" value="50">` : ''}
          ${estrelasSec.map(([k, r]) => linhaEstrelas(k, r)).join('')}
          ${simnaoSec.map(([k, r]) => linhaSimNao(k, r)).join('')}
        </details>`;
      }).join('')}
      <div id="erro"></div>
      <button class="btn">Enviar avaliação</button>
      <button type="button" class="btn-claro" id="voltar">Voltar</button>
    </form>`;
  app.querySelectorAll('.stars').forEach(grupo => {
    grupo.querySelectorAll('button').forEach(b => b.onclick = () => {
      // Tocar de novo na mesma estrela limpa (item opcional pulado).
      const novo = notas[grupo.dataset.campo] === +b.dataset.n && grupo.dataset.campo !== 'notaGeral' ? 0 : +b.dataset.n;
      notas[grupo.dataset.campo] = novo;
      grupo.querySelectorAll('button').forEach(x => x.classList.toggle('on', +x.dataset.n <= novo));
    });
  });
  app.querySelectorAll('.simnao').forEach(grupo => {
    grupo.querySelectorAll('button').forEach(b => b.onclick = () => {
      const valor = b.dataset.v === '1';
      if (comps[grupo.dataset.comp] === valor) delete comps[grupo.dataset.comp];
      else comps[grupo.dataset.comp] = valor;
      grupo.querySelectorAll('button').forEach(x => x.classList.toggle('on', comps[grupo.dataset.comp] === (x.dataset.v === '1')));
    });
  });
  const beleza = document.getElementById('beleza');
  beleza.oninput = () => { belezaMexida = true; document.getElementById('belezaValor').textContent = beleza.value; };
  document.getElementById('voltar').onclick = telaMatches;
  document.getElementById('form').onsubmit = async e => {
    e.preventDefault();
    if (!notas.notaGeral) { document.getElementById('erro').innerHTML = '<div class="erro">Dá a nota geral em estrelas.</div>'; return; }
    try {
      const corpo = { dateId, notaGeral: notas.notaGeral, comportamentos: comps };
      for (const [k, v] of Object.entries(notas)) if (k !== 'notaGeral' && v) corpo[k] = v;
      if (belezaMexida) corpo.beleza = +beleza.value;
      await post('/api/avaliar', corpo);
      alert('Avaliação enviada! A média já aparece no perfil da pessoa.');
      telaMatches();
    } catch (err) { document.getElementById('erro').innerHTML = `<div class="erro">${esc(err.message)}</div>`; }
  };
}

// ---------- Meu perfil ----------
async function telaPerfil() {
  marcarTab('perfil');
  const { perfil } = await api('/api/eu');
  eu = perfil;
  app.innerHTML = '<h1>Meu perfil</h1>' + perfilCard(perfil) + `
    <div class="card">
      <b>Plano atual: Grátis</b>
      <p class="meta">Tudo liberado por hora. A versão paga do AvaliaDate, por Thales Chaves, vem depois.</p>
    </div>
    <form id="editar" class="card">
      <h2>Editar perfil</h2>
      <label>Nome</label><input name="nome" value="${esc(perfil.nome)}" maxlength="60">
      <label>Cidade</label><input name="cidade" value="${esc(perfil.cidade || '')}" maxlength="60">
      <label>Sobre ti</label><textarea name="bio" rows="3" maxlength="500">${esc(perfil.bio || '')}</textarea>
      <label>Trocar foto</label><input name="foto" type="file" accept="image/*">
      ${petCamposHtml(perfil.pet)}
      <button class="btn">Salvar</button>
    </form>
    <button class="btn-claro" id="sair">Sair</button>`;
  ligarPetCampos();
  document.getElementById('editar').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const foto = f.get('foto');
    await api('/api/eu', { method: 'PUT', body: JSON.stringify({
      nome: f.get('nome'), cidade: f.get('cidade'), bio: f.get('bio'), pet: lerPet(f),
      fotoDataUrl: foto && foto.size ? await fotoReduzida(foto) : undefined,
    })});
    telaPerfil();
  };
  document.getElementById('sair').onclick = async () => { await post('/api/logout', {}); eu = null; telaEntrada('login'); };
}

// ---------- Início ----------
function marcarTab(nome) {
  tabs.hidden = false;
  tabs.querySelectorAll('button').forEach(b => b.classList.toggle('ativo', b.dataset.tab === nome));
}
tabs.querySelectorAll('button').forEach(b => b.onclick = () => {
  ({ descobrir: telaDescobrir, matches: telaMatches, perfil: telaPerfil })[b.dataset.tab]();
});
async function iniciar() {
  try {
    const { perfil } = await api('/api/eu');
    eu = perfil;
    telaDescobrir();
  } catch { telaEntrada('cadastro'); }
}
iniciar();

// ---------- App instalável (PWA) ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
(function avisoInstalar() {
  const caixa = document.getElementById('instalar');
  if (!caixa) return;
  const jaInstalado = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (jaInstalado) return; // já abriu pelo app instalado: sem aviso
  try { if (localStorage.getItem('avaliadate-instalar-dispensado')) return; } catch {}
  const dispensar = () => {
    caixa.hidden = true;
    try { localStorage.setItem('avaliadate-instalar-dispensado', '1'); } catch {}
  };
  const mostrar = (texto, comBotao) => {
    caixa.innerHTML = `<div class="instalar-caixa">
      <img src="/icon-192.png" alt="">
      <p>${texto}</p>
      ${comBotao ? '<button class="btn-instalar" id="btn-instalar">Instalar app</button>' : ''}
      <button class="fechar" id="fechar-instalar" aria-label="Fechar aviso">✕</button>
    </div>`;
    caixa.hidden = false;
    document.getElementById('fechar-instalar').onclick = dispensar;
  };
  // Android/Chrome: o navegador oferece a instalação; aí aparece o botão.
  let convite = null;
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    convite = e;
    mostrar('Instala o <b>AvaliaDate</b> no teu celular, grátis e sem loja.', true);
    document.getElementById('btn-instalar').onclick = async () => {
      caixa.hidden = true;
      convite.prompt();
      const escolha = await convite.userChoice.catch(() => null);
      if (!escolha || escolha.outcome !== 'accepted') dispensar();
      convite = null;
    };
  });
  window.addEventListener('appinstalled', () => { caixa.hidden = true; });
  // iPhone/iPad (Safari não oferece botão): instrução curta do caminho manual.
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const safari = /safari/i.test(navigator.userAgent) && !/crios|fxios|edgios/i.test(navigator.userAgent);
  if (ios && safari) {
    mostrar('Pra instalar o <b>AvaliaDate</b> no teu iPhone: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.', false);
  }
})();
