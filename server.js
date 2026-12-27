// AvaliaDate, por Thales Chaves
// App de relacionamento onde as pessoas se avaliam depois do date.
// Node.js puro, sem dependências. Banco em arquivo JSON (data/db.json).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const PUBLIC = path.join(ROOT, 'public');
const DATA_FILE = process.env.DATA_FILE || path.join(ROOT, 'data', 'db.json');
const UPLOADS = path.join(ROOT, 'uploads');
const SESSION_DAYS = 30;

// Estrutura preparada para a versão paga (por hora tudo grátis, sem cobrança).
const PLANS = {
  free: { nome: 'Grátis', precoCentavos: 0, tudoLiberado: true },
  // premium: { nome: 'Premium', precoCentavos: null } // definir depois (Pix/cartão)
};

fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
fs.mkdirSync(UPLOADS, { recursive: true });

// ---------- Banco (JSON persistente, escrita atômica) ----------
let db = { users: [], swipes: [], dates: [], ratings: [], blocks: [], reports: [], sessions: [] };
if (fs.existsSync(DATA_FILE)) {
  try { db = Object.assign(db, JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); } catch (e) { console.error('db.json inválido, começando vazio', e); }
}
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const tmp = DATA_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
    fs.renameSync(tmp, DATA_FILE);
  }, 50);
}
const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();

// ---------- Senha e sessão ----------
function hashPassword(senha) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function checkPassword(senha, stored) {
  const [salt, hash] = String(stored || '').split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(senha, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(hash, 'hex'));
}
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  db.sessions.push({ tokenHash, userId, expiresAt: Date.now() + SESSION_DAYS * 864e5 });
  save();
  return token;
}
function sessionUser(req) {
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)sessao=([a-f0-9]+)/);
  if (!m) return null;
  const tokenHash = crypto.createHash('sha256').update(m[1]).digest('hex');
  const s = db.sessions.find(x => x.tokenHash === tokenHash && x.expiresAt > Date.now());
  if (!s) return null;
  return db.users.find(u => u.id === s.userId) || null;
}

// ---------- Estatísticas / perfil público ----------
// Avaliação pós-date completa, agrupada em seções na tela (ver public/app.js).
// Estrelas (1-5) para qualidades graduáveis; sim/não para comportamentos e fatos;
// barra 0-100% só para beleza. Tudo opcional além da nota geral: item pulado
// fica ausente e não entra na média (avaliações antigas seguem válidas).
const CATEGORIAS = [
  // Aparência e primeira impressão
  'estilo', 'higieneCheiro', 'sorriso', 'energiaPresenca',
  // Conversa e conexão
  'bomPapo', 'carisma', 'humor', 'sabeEscutar', 'inteligencia', 'quimica', 'conversaFluiu', 'normalidade', 'chato',
  // Comportamento e respeito
  'pontualidade', 'gentileza', 'segurancaConforto', 'educacaoMesa',
  // O date em si ('possibilidadeFuturo' é um dos destaques do perfil, junto
  // com bom papo, beleza e quantos dates a pessoa já deu)
  'possibilidadeFuturo', 'escolhaLugar', 'criatividade', 'duracao', 'vontadeRepetir', 'recomendaria',
  // Antes e depois
  'comunicacaoAntes', 'respondeuDepois',
  // Pet
  'gostaAnimais', 'trataPet',
];
const COMPORTAMENTOS = [
  // Aparência
  'igualFoto',
  // Conversa
  'falouSoDeSi', 'falouMalDoEx',
  // Comportamento e respeito
  'abriuPorta', 'respeitouLimites', 'ficouNoCelular', 'gentilComAtendimento', 'insistiu', 'ciume',
  // O date em si
  'chegouNoHorario', 'pagouOuDividiu', 'dariaOutroDate',
  // Antes e depois
  'confirmouEncontro', 'mandouMensagemDepois', 'cancelouRemarcou',
  // Pet
  'petParticipou', 'petBonzinho', 'falouDoPet', 'topaDateComPet', 'alergiaPet',
  // Sinais de alerta
  'bebeuDemais', 'atrasouMuito', 'foiGrosso', 'mentiu', 'pressaIrEmbora', 'sumiuDepois',
];
function stats(userId) {
  const recebidas = db.ratings.filter(r => r.paraId === userId);
  const dates = db.dates.filter(d => d.aId === userId || d.bId === userId);
  // Média só sobre avaliações que responderam o item (número válido).
  const media = campo => {
    const valores = recebidas.map(r => r[campo]).filter(v => typeof v === 'number' && isFinite(v));
    return valores.length ? Math.round((valores.reduce((s, v) => s + v, 0) / valores.length) * 10) / 10 : null;
  };
  const comportamentos = {};
  for (const c of COMPORTAMENTOS) {
    const respondidas = recebidas.filter(r => r.comportamentos && typeof r.comportamentos[c] === 'boolean');
    comportamentos[c] = { sim: respondidas.filter(r => r.comportamentos[c]).length, total: respondidas.length };
  }
  const categorias = {};
  for (const c of CATEGORIAS) categorias[c] = media(c);
  const belezas = recebidas.map(r => r.beleza).filter(v => typeof v === 'number' && isFinite(v));
  return {
    datesCount: dates.length,
    avaliacoesCount: recebidas.length,
    notaMedia: media('notaGeral'),
    belezaMedia: belezas.length ? Math.round(belezas.reduce((s, v) => s + v, 0) / belezas.length) : null,
    categorias, comportamentos,
  };
}
// Pet do perfil: { tem: true, tipo: 'cachorro'|'gato'|'outro', nome, frase }
// ou { tem: false }. Usuários antigos sem o campo contam como "não informou".
const PET_TIPOS = ['cachorro', 'gato', 'outro'];
function parsePet(b) {
  if (b === undefined) return undefined; // não mexeu
  if (b === null) return { tem: false };
  if (typeof b !== 'object' || Array.isArray(b) || typeof b.tem !== 'boolean') return null; // inválido
  if (!b.tem) return { tem: false };
  if (!PET_TIPOS.includes(b.tipo)) return null;
  if (typeof b.nome !== 'string' || !b.nome.trim() || b.nome.trim().length > 40) return null;
  if (b.frase !== undefined && b.frase !== null && (typeof b.frase !== 'string' || b.frase.trim().length > 120)) return null;
  return { tem: true, tipo: b.tipo, nome: clean(b.nome, 40), frase: clean(b.frase, 120) };
}
function publicProfile(u) {
  const pet = u.pet && u.pet.tem ? u.pet : null; // só aparece quem tem pet
  return { id: u.id, nome: u.nome, idade: u.idade, cidade: u.cidade, bio: u.bio, foto: u.foto || null, pet, stats: stats(u.id) };
}
function isMatch(a, b) {
  return db.swipes.some(s => s.deId === a && s.paraId === b && s.gostou)
      && db.swipes.some(s => s.deId === b && s.paraId === a && s.gostou);
}
function blockedBetween(a, b) {
  return db.blocks.some(x => (x.deId === a && x.paraId === b) || (x.deId === b && x.paraId === a));
}

// ---------- HTTP ----------
function send(res, code, obj, headers = {}) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 3 * 1024 * 1024) { reject(new Error('grande')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}); } catch { reject(new Error('json')); } });
    req.on('error', reject);
  });
}
// Limite simples de tentativas (login/cadastro) por IP
const attempts = new Map();
function rateLimited(req) {
  const ip = req.socket.remoteAddress || '?';
  const t = Date.now();
  const list = (attempts.get(ip) || []).filter(x => t - x < 10 * 60 * 1000);
  list.push(t); attempts.set(ip, list);
  return list.length > 30;
}
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const clean = (s, max) => String(s || '').trim().slice(0, max);

async function api(req, res, url) {
  const me = sessionUser(req);
  const needAuth = () => { if (!me) { send(res, 401, { erro: 'Faça login para continuar.' }); return true; } return false; };

  if (url.pathname === '/api/stats' && req.method === 'GET') {
    // Público, só contagens agregadas — nenhum dado pessoal.
    let matches = 0;
    for (let i = 0; i < db.users.length; i++)
      for (let j = i + 1; j < db.users.length; j++)
        if (isMatch(db.users[i].id, db.users[j].id) && !blockedBetween(db.users[i].id, db.users[j].id)) matches++;
    return send(res, 200, {
      usuarios: db.users.length,
      matches,
      dates: db.dates.length,
      avaliacoes: db.ratings.length,
    });
  }

  if (url.pathname === '/api/cadastro' && req.method === 'POST') {
    if (rateLimited(req)) return send(res, 429, { erro: 'Muitas tentativas. Espera um pouco.' });
    const b = await readBody(req);
    const nome = clean(b.nome, 60), email = clean(b.email, 120).toLowerCase(), senha = String(b.senha || '');
    const idade = parseInt(b.idade, 10), cidade = clean(b.cidade, 60), bio = clean(b.bio, 500);
    if (!nome || !emailOk(email)) return send(res, 400, { erro: 'Nome e e-mail válido são obrigatórios.' });
    if (senha.length < 6) return send(res, 400, { erro: 'A senha precisa de pelo menos 6 caracteres.' });
    if (!idade || idade < 18) return send(res, 400, { erro: 'O AvaliaDate é só para maiores de 18 anos.' });
    if (idade > 120) return send(res, 400, { erro: 'Idade inválida.' });
    if (db.users.some(u => u.email === email)) return send(res, 409, { erro: 'Esse e-mail já tem cadastro. Tenta entrar.' });
    const pet = parsePet(b.pet);
    if (pet === null) return send(res, 400, { erro: 'Dados do pet inválidos: tipo (cachorro, gato ou outro), nome até 40 letras e frase até 120.' });
    let foto = null;
    if (b.fotoDataUrl) foto = savePhoto(b.fotoDataUrl);
    else if (b.fotoUrl && /^https?:\/\//.test(b.fotoUrl)) foto = clean(b.fotoUrl, 500);
    const user = { id: id(), nome, email, senhaHash: hashPassword(senha), idade, cidade, bio, foto, pet: pet || { tem: false }, plano: 'free', criadoEm: now() };
    db.users.push(user); save();
    const token = createSession(user.id);
    return send(res, 201, { perfil: publicProfile(user) }, { 'Set-Cookie': cookie(token) });
  }

  if (url.pathname === '/api/login' && req.method === 'POST') {
    if (rateLimited(req)) return send(res, 429, { erro: 'Muitas tentativas. Espera um pouco.' });
    const b = await readBody(req);
    const user = db.users.find(u => u.email === clean(b.email, 120).toLowerCase());
    if (!user || !checkPassword(String(b.senha || ''), user.senhaHash)) return send(res, 401, { erro: 'E-mail ou senha incorretos.' });
    const token = createSession(user.id);
    return send(res, 200, { perfil: publicProfile(user) }, { 'Set-Cookie': cookie(token) });
  }

  if (url.pathname === '/api/logout' && req.method === 'POST') {
    if (me) { db.sessions = db.sessions.filter(s => s.userId !== me.id); save(); }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sessao=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax' });
  }

  if (url.pathname === '/api/eu' && req.method === 'GET') {
    if (needAuth()) return;
    return send(res, 200, { perfil: { ...publicProfile(me), email: me.email, plano: me.plano || 'free', pet: me.pet || { tem: false } }, planos: PLANS });
  }

  if (url.pathname === '/api/eu' && req.method === 'PUT') {
    if (needAuth()) return;
    const b = await readBody(req);
    if (b.nome) me.nome = clean(b.nome, 60);
    if (b.cidade !== undefined) me.cidade = clean(b.cidade, 60);
    if (b.bio !== undefined) me.bio = clean(b.bio, 500);
    if (b.pet !== undefined) {
      const pet = parsePet(b.pet);
      if (pet === null) return send(res, 400, { erro: 'Dados do pet inválidos: tipo (cachorro, gato ou outro), nome até 40 letras e frase até 120.' });
      me.pet = pet;
    }
    if (b.fotoDataUrl) me.foto = savePhoto(b.fotoDataUrl) || me.foto;
    else if (b.fotoUrl !== undefined) me.foto = /^https?:\/\//.test(b.fotoUrl) ? clean(b.fotoUrl, 500) : null;
    save();
    return send(res, 200, { perfil: publicProfile(me) });
  }

  if (url.pathname === '/api/descobrir' && req.method === 'GET') {
    if (needAuth()) return;
    const vistos = new Set(db.swipes.filter(s => s.deId === me.id).map(s => s.paraId));
    const lista = db.users
      .filter(u => u.id !== me.id && !vistos.has(u.id) && !blockedBetween(me.id, u.id))
      .map(publicProfile);
    return send(res, 200, { perfis: lista });
  }

  if (url.pathname === '/api/curtir' && req.method === 'POST') {
    if (needAuth()) return;
    const b = await readBody(req);
    const outro = db.users.find(u => u.id === b.paraId);
    if (!outro || outro.id === me.id) return send(res, 400, { erro: 'Perfil inválido.' });
    if (blockedBetween(me.id, outro.id)) return send(res, 403, { erro: 'Perfil indisponível.' });
    db.swipes = db.swipes.filter(s => !(s.deId === me.id && s.paraId === outro.id));
    db.swipes.push({ deId: me.id, paraId: outro.id, gostou: !!b.gostou, em: now() });
    save();
    return send(res, 200, { match: !!b.gostou && isMatch(me.id, outro.id) });
  }

  if (url.pathname === '/api/matches' && req.method === 'GET') {
    if (needAuth()) return;
    const matches = db.users
      .filter(u => u.id !== me.id && isMatch(me.id, u.id) && !blockedBetween(me.id, u.id))
      .map(u => {
        const dates = db.dates.filter(d => (d.aId === me.id && d.bId === u.id) || (d.aId === u.id && d.bId === me.id));
        return { perfil: publicProfile(u), dates: dates.map(d => dateView(d, me.id)) };
      });
    return send(res, 200, { matches });
  }

  if (url.pathname === '/api/dates' && req.method === 'POST') {
    if (needAuth()) return;
    const b = await readBody(req);
    const outro = db.users.find(u => u.id === b.paraId);
    if (!outro || outro.id === me.id) return send(res, 400, { erro: 'Perfil inválido.' });
    if (!isMatch(me.id, outro.id)) return send(res, 403, { erro: 'Só dá para registrar date com quem deu match contigo.' });
    if (blockedBetween(me.id, outro.id)) return send(res, 403, { erro: 'Perfil indisponível.' });
    const date = { id: id(), aId: me.id, bId: outro.id, quando: clean(b.quando, 40) || now().slice(0, 10), criadoEm: now() };
    db.dates.push(date); save();
    return send(res, 201, { date: dateView(date, me.id) });
  }

  if (url.pathname === '/api/avaliar' && req.method === 'POST') {
    if (needAuth()) return;
    const b = await readBody(req);
    const date = db.dates.find(d => d.id === b.dateId);
    if (!date || (date.aId !== me.id && date.bId !== me.id)) return send(res, 404, { erro: 'Date não encontrado.' });
    const paraId = date.aId === me.id ? date.bId : date.aId;
    if (paraId === me.id) return send(res, 400, { erro: 'Ninguém avalia a si mesmo.' });
    if (db.ratings.some(r => r.dateId === date.id && r.deId === me.id)) return send(res, 409, { erro: 'Tu já avaliou esse date.' });
    // Validação estrita: só itens conhecidos, tipos e faixas certos.
    // Item opcional ausente/null é pulado; item presente inválido é rejeitado.
    const estrelaValida = v => Number.isInteger(v) && v >= 1 && v <= 5;
    if (!estrelaValida(b.notaGeral)) return send(res, 400, { erro: 'Dá a nota geral em estrelas (1 a 5).' });
    const rating = { id: id(), dateId: date.id, deId: me.id, paraId, notaGeral: b.notaGeral, comportamentos: {}, em: now() };
    if (b.beleza !== undefined && b.beleza !== null) {
      if (!Number.isInteger(b.beleza) || b.beleza < 0 || b.beleza > 100) return send(res, 400, { erro: 'A barra de beleza vai de 0 a 100%.' });
      rating.beleza = b.beleza;
    }
    for (const c of CATEGORIAS) {
      if (b[c] === undefined || b[c] === null) continue;
      if (!estrelaValida(b[c])) return send(res, 400, { erro: 'Categoria em estrelas precisa ser de 1 a 5.' });
      rating[c] = b[c];
    }
    if (b.comportamentos !== undefined && b.comportamentos !== null) {
      if (typeof b.comportamentos !== 'object' || Array.isArray(b.comportamentos)) return send(res, 400, { erro: 'Comportamentos inválidos.' });
      for (const c of COMPORTAMENTOS) {
        const v = b.comportamentos[c];
        if (v === undefined || v === null) continue;
        if (typeof v !== 'boolean') return send(res, 400, { erro: 'Comportamento precisa ser sim ou não.' });
        rating.comportamentos[c] = v;
      }
    }
    db.ratings.push(rating); save();
    return send(res, 201, { ok: true, perfilAvaliado: publicProfile(db.users.find(u => u.id === paraId)) });
  }

  if (url.pathname === '/api/bloquear' && req.method === 'POST') {
    if (needAuth()) return;
    const b = await readBody(req);
    if (b.paraId && b.paraId !== me.id && !db.blocks.some(x => x.deId === me.id && x.paraId === b.paraId)) {
      db.blocks.push({ deId: me.id, paraId: b.paraId, em: now() }); save();
    }
    return send(res, 200, { ok: true });
  }

  if (url.pathname === '/api/denunciar' && req.method === 'POST') {
    if (needAuth()) return;
    const b = await readBody(req);
    if (b.paraId && b.paraId !== me.id) {
      db.reports.push({ id: id(), deId: me.id, paraId: b.paraId, motivo: clean(b.motivo, 500), em: now() }); save();
    }
    return send(res, 200, { ok: true });
  }

  return send(res, 404, { erro: 'Não encontrado.' });
}
function dateView(d, meuId) {
  return {
    id: d.id, quando: d.quando,
    euAvaliei: db.ratings.some(r => r.dateId === d.id && r.deId === meuId),
    outroAvaliou: db.ratings.some(r => r.dateId === d.id && r.deId !== meuId),
  };
}
function cookie(token) {
  const secure = process.env.COOKIE_SECURE === '1' ? '; Secure' : '';
  return `sessao=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}
function savePhoto(dataUrl) {
  const m = String(dataUrl).match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 2 * 1024 * 1024) return null;
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const name = id() + '.' + ext;
  fs.writeFileSync(path.join(UPLOADS, name), buf);
  return '/uploads/' + name;
}

// ---------- Arquivos estáticos ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8' };
function serveStatic(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Não encontrado'); }
  const headers = { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' };
  // Service worker e página inicial sempre frescos, para atualização do app
  // (PWA) chegar sem prender ninguém em versão velha.
  const nome = path.basename(file);
  if (nome === 'sw.js' || nome === 'index.html' || nome === 'manifest.webmanifest') headers['Cache-Control'] = 'no-cache';
  res.writeHead(200, headers);
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/uploads/')) {
      const name = path.basename(url.pathname);
      return serveStatic(res, path.join(UPLOADS, name));
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    return serveStatic(res, fs.existsSync(file) ? file : path.join(PUBLIC, 'index.html'));
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { erro: 'Algo deu errado. Tenta de novo.' });
  }
});
server.listen(PORT, () => console.log(`AvaliaDate rodando em http://localhost:${PORT}`));
