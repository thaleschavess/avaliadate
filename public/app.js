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
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Sessão guardada também em localStorage e enviada como Bearer, além do
// cookie: se o navegador/PWA descartar o cookie, o login não cai. Erro
// temporário (rede, timeout, servidor acordando, 5xx) nunca apaga o token;
// só um 401 de verdade (sessão vencida/inválida) desloga.
const TOKEN_KEY = 'avaliadate-token';
let tokenSessao = null;
try { tokenSessao = localStorage.getItem(TOKEN_KEY); } catch {}
function guardarToken(token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return;
  tokenSessao = token;
  try { localStorage.setItem(TOKEN_KEY, token); } catch {}
}
function limparToken() {
  tokenSessao = null;
  try { localStorage.removeItem(TOKEN_KEY); } catch {}
}
// Lembra o e-mail neste aparelho: quem ja tem conta cai direto na tela de
// ENTRAR (com e-mail preenchido), nao na de cadastro. Cair no cadastro ao
// abrir deslogado fazia a pessoa tentar recriar a conta e achar que a
// conta antiga tinha sido apagada.
const EMAIL_KEY = 'avaliadate-email';
function lembrarEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return;
  try { localStorage.setItem(EMAIL_KEY, email.trim().toLowerCase()); } catch {}
}
function emailLembrado() {
  try { return localStorage.getItem(EMAIL_KEY) || ''; } catch { return ''; }
}
class ErroApi extends Error {
  constructor(mensagem, status, temporario) {
    super(mensagem);
    this.status = status;
    this.temporario = !!temporario;
  }
}
async function api(path, opts = {}) {
  const { timeoutMs = 30000, ...fetchOpts } = opts;
  const headers = { 'Content-Type': 'application/json', ...(fetchOpts.headers || {}) };
  if (tokenSessao) headers.Authorization = `Bearer ${tokenSessao}`;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  let r;
  try {
    r = await fetch(path, {
      credentials: 'same-origin',
      ...fetchOpts,
      headers,
      signal: controller ? controller.signal : undefined,
    });
  } catch (e) {
    const timeout = e && e.name === 'AbortError';
    throw new ErroApi(
      timeout ? 'O servidor está demorando pra responder. Pode ser ele acordando — tenta de novo em instantes.'
              : 'Sem conexão com o servidor agora. Confere tua internet e tenta de novo.',
      0, true);
  } finally {
    if (timer) clearTimeout(timer);
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const temporario = r.status >= 500 || r.status === 408 || r.status === 429;
    // 401 com o app já logado = sessão vencida de verdade: aí sim desloga.
    // Na tela de entrada/início (eu == null) quem trata é a própria tela.
    if (r.status === 401 && eu && path !== '/api/login' && path !== '/api/cadastro') {
      limparToken();
      eu = null;
      telaEntrada('login', 'Tua sessão expirou. Entra de novo pra continuar.');
    }
    throw new ErroApi(data.erro || 'Algo deu errado. Tenta de novo.', r.status, temporario);
  }
  return data;
}
const post = (path, body) => api(path, { method: 'POST', body: JSON.stringify(body) });

// Carregamento com a marca na hora, em vez de tela em branco enquanto a
// hospedagem grátis acorda.
function telaCarregando(titulo = 'Acordando o AvaliaDate…', texto = 'Pode demorar um pouquinho na primeira vez.') {
  app.innerHTML = `
    <div class="carregando" role="status" aria-live="polite">
      <div class="spinner" aria-hidden="true">⭐</div>
      <h1>${esc(titulo)}</h1>
      <p class="sub">${esc(texto)}</p>
      <div class="esqueleto" aria-hidden="true"><i></i><i></i><i></i></div>
    </div>`;
}
function telaErroCarregamento(err, tentarDeNovo) {
  if (err && err.status === 401) return; // sessão vencida: api() já mandou pro login
  app.innerHTML = `
    <div class="vazio">
      <h2>Não consegui carregar agora</h2>
      <p>${esc((err && err.message) || 'Algo deu errado.')} Tu continua logado(a) — é só tentar de novo.</p>
      <button class="btn" id="tentar-de-novo">Tentar de novo</button>
    </div>`;
  document.getElementById('tentar-de-novo').onclick = tentarDeNovo;
}
function avisarErroAcao(err) {
  if (err && err.status === 401) return;
  alert(((err && err.message) || 'Algo deu errado.') + ' Tu continua logado(a); tenta de novo.');
}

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
  const emailSalvo = emailLembrado();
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
      <label>E-mail</label><input name="email" type="email" required value="${esc(emailSalvo)}" autocomplete="email" autocapitalize="none" autocorrect="off" spellcheck="false" inputmode="email">
      ${!cadastro && emailSalvo ? '<p class="meta">Tua conta continua aqui: é só colocar a senha e entrar. Sair do app não apaga a conta.</p>' : ''}
      <label>Senha</label>
      <div class="senha-campo">
        <input name="senha" id="senha" type="password" required minlength="6" autocomplete="${cadastro ? 'new-password' : 'current-password'}" autocapitalize="none" autocorrect="off" spellcheck="false">
        <button type="button" class="mostrar-senha" id="mostrar-senha" aria-label="Mostrar senha">Mostrar</button>
      </div>
      <div id="form-erro"></div>
      <button class="btn" id="form-btn">${cadastro ? 'Criar meu perfil grátis' : 'Entrar'}</button>
    </form>
    <p style="text-align:center">${cadastro ? 'Já tem perfil?' : 'Ainda não tem perfil?'}
      <button class="link" id="trocar">${cadastro ? 'Entrar' : 'Criar perfil'}</button></p>`;
  ligarPetCampos();
  const campoSenha = document.getElementById('senha');
  const btnSenha = document.getElementById('mostrar-senha');
  if (campoSenha && btnSenha) {
    btnSenha.onclick = () => {
      const mostrar = campoSenha.type === 'password';
      campoSenha.type = mostrar ? 'text' : 'password';
      btnSenha.textContent = mostrar ? 'Ocultar' : 'Mostrar';
      btnSenha.setAttribute('aria-label', mostrar ? 'Ocultar senha' : 'Mostrar senha');
      campoSenha.focus();
    };
  }
  document.getElementById('trocar').onclick = () => telaEntrada(cadastro ? 'login' : 'cadastro');
  document.getElementById('form').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const btn = document.getElementById('form-btn');
    const caixaErro = document.getElementById('form-erro');
    btn.disabled = true;
    btn.textContent = cadastro ? 'Criando teu perfil…' : 'Entrando…';
    caixaErro.innerHTML = '';
    try {
      let dados;
      if (cadastro) {
        const foto = f.get('foto');
        const fotoDataUrl = foto && foto.size ? await fotoReduzida(foto) : null;
        dados = await post('/api/cadastro', { nome: f.get('nome'), idade: f.get('idade'), cidade: f.get('cidade'), bio: f.get('bio'), email: f.get('email'), senha: f.get('senha'), fotoDataUrl, pet: lerPet(f) });
      } else {
        dados = await post('/api/login', { email: f.get('email'), senha: f.get('senha') });
      }
      guardarToken(dados && dados.token);
      lembrarEmail(f.get('email'));
      iniciar();
    } catch (err) {
      // Cadastro com e-mail que ja existe: a conta NAO foi apagada. Leva
      // direto pra tela de entrar, com o e-mail preenchido.
      if (cadastro && err.status === 409) {
        lembrarEmail(f.get('email'));
        telaEntrada('login', 'Esse e-mail já tem conta no AvaliaDate, ela não foi apagada. Coloca tua senha e entra.');
        return;
      }
      // Sem redesenhar a tela: o que a pessoa digitou continua aí.
      const dica = err.temporario && cadastro
        ? ' Se o cadastro tiver sido criado mesmo assim, toca em Entrar com o mesmo e-mail e senha.'
        : '';
      caixaErro.innerHTML = `<div class="erro">${esc(err.message + dica)}</div>`;
      btn.disabled = false;
      btn.textContent = cadastro ? 'Criar meu perfil grátis' : 'Entrar';
    }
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
  telaCarregando('Carregando perfis…', 'Só um instante.');
  let perfis;
  try { ({ perfis } = await api('/api/descobrir')); }
  catch (err) { telaErroCarregamento(err, telaDescobrir); return; }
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
    try {
      const r = await post('/api/curtir', { paraId: p.id, gostou });
      if (r.match) alert(`Deu match com ${p.nome}! Vai em Matches pra registrar o date e avaliar depois.`);
      telaDescobrir();
    } catch (err) { avisarErroAcao(err); }
  };
  document.getElementById('curtir').onclick = () => swipe(true);
  document.getElementById('passar').onclick = () => swipe(false);
  document.getElementById('bloquear').onclick = async () => {
    try { await post('/api/bloquear', { paraId: p.id }); telaDescobrir(); }
    catch (err) { avisarErroAcao(err); }
  };
  document.getElementById('denunciar').onclick = async () => {
    const motivo = prompt('Qual o motivo da denúncia?');
    if (motivo !== null) {
      try { await post('/api/denunciar', { paraId: p.id, motivo }); alert('Denúncia registrada. Obrigado.'); }
      catch (err) { avisarErroAcao(err); }
    }
  };
}

// ---------- Matches e avaliação ----------
async function telaMatches() {
  marcarTab('matches');
  telaCarregando('Carregando matches…', 'Só um instante.');
  let matches;
  try { ({ matches } = await api('/api/matches')); }
  catch (err) { telaErroCarregamento(err, telaMatches); return; }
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
    try { await post('/api/dates', { paraId: b.dataset.date }); telaMatches(); }
    catch (err) { avisarErroAcao(err); }
  });
  app.querySelectorAll('[data-bloquear]').forEach(b => b.onclick = async () => {
    try { await post('/api/bloquear', { paraId: b.dataset.bloquear }); telaMatches(); }
    catch (err) { avisarErroAcao(err); }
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
      <button class="btn" id="enviar-avaliacao">Enviar avaliação</button>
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
    const btn = document.getElementById('enviar-avaliacao');
    btn.disabled = true;
    btn.textContent = 'Enviando…';
    try {
      const corpo = { dateId, notaGeral: notas.notaGeral, comportamentos: comps };
      for (const [k, v] of Object.entries(notas)) if (k !== 'notaGeral' && v) corpo[k] = v;
      if (belezaMexida) corpo.beleza = +beleza.value;
      await post('/api/avaliar', corpo);
      alert('Avaliação enviada! A média já aparece no perfil da pessoa.');
      telaMatches();
    } catch (err) {
      if (err.status !== 401) {
        document.getElementById('erro').innerHTML = `<div class="erro">${esc(err.message)} Tu continua logado(a) e a avaliação continua preenchida aqui — tenta enviar de novo.</div>`;
        btn.disabled = false;
        btn.textContent = 'Enviar avaliação';
      }
    }
  };
}

// ---------- Meu perfil ----------
async function telaPerfil() {
  marcarTab('perfil');
  telaCarregando('Carregando teu perfil…', 'Só um instante.');
  let perfil;
  try { ({ perfil } = await api('/api/eu')); }
  catch (err) { telaErroCarregamento(err, telaPerfil); return; }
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
      <div id="editar-erro"></div>
      <button class="btn" id="salvar-perfil">Salvar</button>
    </form>
    <button class="btn-claro" id="sair">Sair</button>`;
  ligarPetCampos();
  document.getElementById('editar').onsubmit = async e => {
    e.preventDefault();
    const f = new FormData(e.target);
    const foto = f.get('foto');
    const btn = document.getElementById('salvar-perfil');
    btn.disabled = true;
    btn.textContent = 'Salvando…';
    try {
      await api('/api/eu', { method: 'PUT', body: JSON.stringify({
        nome: f.get('nome'), cidade: f.get('cidade'), bio: f.get('bio'), pet: lerPet(f),
        fotoDataUrl: foto && foto.size ? await fotoReduzida(foto) : undefined,
      })});
      telaPerfil();
    } catch (err) {
      if (err.status !== 401) {
        document.getElementById('editar-erro').innerHTML = `<div class="erro">${esc(err.message)} Tu continua logado(a); tenta salvar de novo.</div>`;
        btn.disabled = false;
        btn.textContent = 'Salvar';
      }
    }
  };
  document.getElementById('sair').onclick = async () => {
    if (!confirm('Sair do AvaliaDate neste aparelho? Tua conta NÃO é apagada: pra voltar, é só entrar com teu e-mail e senha.')) return;
    lembrarEmail(perfil.email);
    let confirmado = true;
    try { await post('/api/logout', {}); } catch { confirmado = false; }
    // Limpa o token local de qualquer jeito; no caminho normal o servidor
    // já invalidou a sessão acima.
    limparToken();
    eu = null;
    telaEntrada('login', confirmado ? 'Tu saiu neste aparelho. Tua conta continua aqui: coloca a senha pra entrar de novo.' : 'Tu saiu neste aparelho, mas não consegui confirmar com o servidor. Tua conta continua aqui: coloca a senha pra entrar de novo.');
  };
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
  // A hospedagem grátis dorme sem visita e a primeira chamada pode demorar
  // mais de um minuto. Erro temporário aqui NÃO é logout: mostra a tela de
  // acordando e tenta de novo com espera crescente. Só um 401 de verdade
  // (servidor respondeu que não há sessão) manda pra tela de entrada.
  const esperas = [1500, 3000, 6000, 10000];
  telaCarregando();
  for (let tentativa = 0; ; tentativa++) {
    try {
      const dados = await api('/api/eu', { timeoutMs: 25000 });
      guardarToken(dados && dados.token);
      if (dados && dados.perfil) lembrarEmail(dados.perfil.email);
      eu = dados.perfil;
      telaDescobrir();
      return;
    } catch (err) {
      if (err.status === 401) {
        limparToken();
        eu = null;
        // Quem ja entrou neste aparelho vai pra tela de ENTRAR, nao pra de
        // cadastro: a conta existe, so a sessao acabou.
        if (emailLembrado()) telaEntrada('login', 'Tua sessão acabou neste aparelho, mas tua conta continua aqui. Coloca a senha pra entrar de novo.');
        else telaEntrada('cadastro');
        return;
      }
      if (!err.temporario) {
        telaEntrada(emailLembrado() ? 'login' : 'cadastro', err.message);
        return;
      }
      if (tentativa < esperas.length) {
        telaCarregando('Acordando o AvaliaDate…',
          `O servidor estava dormindo. Tentando de novo (${tentativa + 2} de ${esperas.length + 1})…`);
        await sleep(esperas[tentativa]);
        continue;
      }
      tabs.hidden = true;
      app.innerHTML = `
        <div class="vazio">
          <h2>O AvaliaDate não acordou ainda</h2>
          <p>${esc(err.message)} Teu login continua guardado neste aparelho — não precisa entrar de novo.</p>
          <button class="btn" id="tentar-iniciar">Tentar de novo</button>
          <button class="btn-claro" id="ir-login">Ir pra tela de entrada</button>
        </div>`;
      document.getElementById('tentar-iniciar').onclick = iniciar;
      document.getElementById('ir-login').onclick = () => telaEntrada('login');
      return;
    }
  }
}
// Link de redefinição de senha (?reset=...): a pessoa define a senha nova
// ela mesma, sem mandar senha pra ninguém. Link de uso único, vence em 2h.
const resetToken = new URLSearchParams(location.search).get('reset');
if (resetToken) {
  tabs.hidden = true;
  app.innerHTML = `
    <h1>Define tua senha nova 🔑</h1>
    <p class="sub">Tua conta continua a mesma, com perfil e matches. Só a senha muda.</p>
    <form id="form-reset" class="card">
      <label>Senha nova</label>
      <div class="senha-campo">
        <input name="senha" id="senha" type="password" required minlength="6" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false">
        <button type="button" class="mostrar-senha" id="mostrar-senha" aria-label="Mostrar senha">Mostrar</button>
      </div>
      <div id="form-erro"></div>
      <button class="btn" id="form-btn">Salvar senha e entrar</button>
    </form>`;
  const campo = document.getElementById('senha');
  const btnMostrar = document.getElementById('mostrar-senha');
  btnMostrar.onclick = () => {
    const mostrar = campo.type === 'password';
    campo.type = mostrar ? 'text' : 'password';
    btnMostrar.textContent = mostrar ? 'Ocultar' : 'Mostrar';
    campo.focus();
  };
  document.getElementById('form-reset').onsubmit = async e => {
    e.preventDefault();
    const btn = document.getElementById('form-btn');
    btn.disabled = true; btn.textContent = 'Salvando…';
    try {
      const dados = await post('/api/redefinir-senha', { token: resetToken, senha: new FormData(e.target).get('senha') });
      guardarToken(dados && dados.token);
      history.replaceState(null, '', '/');
      iniciar();
    } catch (err) {
      document.getElementById('form-erro').innerHTML = `<div class="erro">${esc(err.message)}</div>`;
      btn.disabled = false; btn.textContent = 'Salvar senha e entrar';
    }
  };
} else {
  iniciar();
}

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
      <img src="/icon-192.png?v=4" alt="">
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
