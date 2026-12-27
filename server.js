// AvaliaDate, por Thales Chaves
// App de relacionamento onde as pessoas se avaliam depois do date.
// Node.js puro, sem dependências. Banco: Upstash Redis (REST) quando as
// variáveis UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN estão definidas
// (necessário em hospedagem com disco temporário, ex.: Render grátis, onde
// data/db.json some a cada atualização/reinício); sem elas, arquivo local
// data/db.json (desenvolvimento/teste).
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const zlib = require('zlib');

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

// ---------- Banco ----------
// O banco inteiro (users, sessions, swipes, dates, ratings, blocks, reports)
// vive num único objeto JSON. Com Upstash configurado, ele fica numa chave
// do Redis ("avaliadate:db") e sobrevive a reinícios/atualizações da
// hospedagem; sem Upstash, fica no arquivo local data/db.json.
const UPSTASH_URL = String(process.env.UPSTASH_REDIS_REST_URL || '').trim().replace(/\/+$/, '');
const UPSTASH_TOKEN = String(process.env.UPSTASH_REDIS_REST_TOKEN || '').trim();
const UPSTASH_KEY = String(process.env.AVALIADATE_DB_KEY || 'avaliadate:db').trim() || 'avaliadate:db';
const USE_UPSTASH = !!(UPSTASH_URL && UPSTASH_TOKEN);
if ((UPSTASH_URL && !UPSTASH_TOKEN) || (!UPSTASH_URL && UPSTASH_TOKEN)) {
  console.error('Upstash mal configurado: defina UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN juntos. Usando banco local por enquanto.');
}
const emptyDb = () => ({ users: [], swipes: [], dates: [], ratings: [], blocks: [], reports: [], sessions: [] });
let db = emptyDb();
function normalizeDb(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('banco remoto em formato inválido');
  const out = emptyDb();
  for (const k of Object.keys(out)) {
    if (raw[k] === undefined) continue;
    if (!Array.isArray(raw[k])) throw new Error(`banco remoto inválido: ${k} não é lista`);
    out[k] = raw[k];
  }
  return out;
}
function loadLocalDb() {
  if (!fs.existsSync(DATA_FILE)) return null;
  try { return normalizeDb(JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))); }
  catch (e) { console.error('db.json inválido, começando vazio', e); return null; }
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function upstash(commandPath, options = {}) {
  const res = await fetch(`${UPSTASH_URL}/${commandPath}`, {
    ...options,
    headers: { Authorization: `Bearer ${UPSTASH_TOKEN}`, ...(options.headers || {}) },
    signal: AbortSignal.timeout(8000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body || body.error) {
    throw new Error(`Upstash respondeu ${res.status}${body && body.error ? ': ' + body.error : ''}`);
  }
  return body.result;
}
// Lê o banco remoto. Retorna null se a chave ainda não existe (primeiro uso).
async function loadRemoteDb() {
  const result = await upstash(`get/${encodeURIComponent(UPSTASH_KEY)}`);
  if (result === null || result === undefined) return null;
  return normalizeDb(typeof result === 'string' ? JSON.parse(result) : result);
}

// Estado da persistência remota. Se a leitura inicial falhar, o app sobe em
// modo degradado e NÃO grava por cima do banco remoto (para nunca trocar as
// contas reais por um banco vazio); ele tenta reler em segundo plano e só
// volta a gravar depois de uma leitura bem-sucedida.
let remoteReady = !USE_UPSTASH;
let mutatedWhileDegraded = false;
let saveTimer = null;
let saveDirty = false;
let saveInFlight = null;
let retryTimer = null;

// Grava e espera a confirmação remota. Usado nas operações críticas
// (cadastro, login, logout): responder antes de persistir fazia a conta ou
// a sessão sumir se a hospedagem reiniciasse logo em seguida, e a pessoa
// achava que a conta tinha sido apagada.
async function saveAndWait() {
  save();
  if (!USE_UPSTASH || !remoteReady) return;
  clearTimeout(saveTimer);
  await flushRemoteSave();
  // Se algo mudou durante a gravação, grava a versão final também.
  if (saveDirty && remoteReady && !retryTimer) await flushRemoteSave();
}
function save() {
  if (!USE_UPSTASH) {
    // Escrita local imediata e atômica: nada se perde se o processo encerrar
    // logo depois de uma alteração.
    try {
      const tmp = DATA_FILE + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(db, null, 2));
      fs.renameSync(tmp, DATA_FILE);
    } catch (e) { console.error('Falha ao salvar db.json', e); }
    return;
  }
  saveDirty = true;
  if (!remoteReady) { mutatedWhileDegraded = true; return; } // não sobrescreve sem ter lido
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushRemoteSave, 50); // debounce: junta gravações seguidas
}
// Escrita serializada: uma por vez, sempre a versão completa mais recente.
// Se algo mudar durante a gravação, grava de novo ao terminar.
function flushRemoteSave() {
  retryTimer = null;
  if (saveInFlight || !saveDirty || !remoteReady) return saveInFlight;
  saveDirty = false;
  const snapshot = JSON.stringify(db);
  saveInFlight = (async () => {
    let lastError = null;
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await upstash(`set/${encodeURIComponent(UPSTASH_KEY)}`, { method: 'POST', body: snapshot });
        lastError = null;
        break;
      } catch (e) {
        lastError = e;
        if (attempt < 3) await sleep(attempt * 600);
      }
    }
    if (lastError) {
      console.error('Falha ao salvar no Upstash (tentando de novo em 10s):', lastError.message);
      saveDirty = true;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(flushRemoteSave, 10000);
    }
  })().finally(() => {
    saveInFlight = null;
    if (saveDirty && remoteReady && !retryTimer) flushRemoteSave();
    else if (saveDirty && remoteReady) { /* retry já agendado */ }
  });
  return saveInFlight;
}
// Mescla o que foi criado em modo degradado com o banco remoto relido,
// sem duplicar (por id/tokenHash/chaves compostas). Em conflito de e-mail,
// o cadastro remoto (original) vence.
function mergeDb(remote, local) {
  const byKey = (rem, loc, keyFn) => {
    const seen = new Set(rem.map(keyFn));
    return rem.concat(loc.filter(x => !seen.has(keyFn(x))));
  };
  const remoteEmails = new Set(remote.users.map(u => u.email));
  return {
    users: remote.users.concat(local.users.filter(u => !remoteEmails.has(u.email) && !remote.users.some(r => r.id === u.id))),
    sessions: byKey(remote.sessions, local.sessions, s => s.tokenHash),
    swipes: byKey(remote.swipes, local.swipes, s => `${s.deId}>${s.paraId}`),
    dates: byKey(remote.dates, local.dates, d => d.id),
    ratings: byKey(remote.ratings, local.ratings, r => r.id),
    blocks: byKey(remote.blocks, local.blocks, b => `${b.deId}>${b.paraId}`),
    reports: byKey(remote.reports, local.reports, r => r.id),
  };
}
async function initDb() {
  if (!USE_UPSTASH) {
    db = loadLocalDb() || emptyDb();
    console.log('Banco local (data/db.json). Para persistência em hospedagem com disco temporário, configure o Upstash.');
    return;
  }
  let lastError = null;
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const remote = await loadRemoteDb();
      if (remote) {
        db = remote;
        console.log(`Banco carregado do Upstash (${db.users.length} usuários).`);
      } else {
        // Primeiro uso: se houver banco local com dados, migra ele para o Upstash.
        const local = loadLocalDb();
        db = local || emptyDb();
        console.log(local && local.users.length
          ? `Upstash vazio: migrando banco local (${local.users.length} usuários) para o Upstash.`
          : 'Upstash vazio: começando banco novo no Upstash.');
      }
      remoteReady = true;
      save(); // garante a chave criada/migrada
      return;
    } catch (e) {
      lastError = e;
      console.error(`Tentativa ${attempt} de ler o Upstash falhou:`, e.message);
      if (attempt < 4) await sleep(attempt * 1000);
    }
  }
  // Degradado: sobe mesmo assim (site no ar), sem gravar por cima do remoto.
  console.error('Upstash inacessível na subida. Modo degradado: o app funciona, mas NÃO grava no banco remoto até reler com sucesso, para não apagar as contas existentes.', lastError && lastError.message);
  db = emptyDb();
  remoteReady = false;
  const recover = async () => {
    try {
      const remote = await loadRemoteDb();
      db = mutatedWhileDegraded && remote ? mergeDb(remote, db) : (remote || db);
      remoteReady = true;
      mutatedWhileDegraded = false;
      console.log(`Upstash relido com sucesso (${db.users.length} usuários). Persistência normalizada.`);
      saveDirty = true;
      flushRemoteSave();
    } catch (e) {
      console.error('Ainda sem conseguir ler o Upstash:', e.message);
      setTimeout(recover, 30000).unref();
    }
  };
  setTimeout(recover, 15000).unref();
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
  if (!salt || !hash || !/^[a-f0-9]+$/i.test(hash)) return false;
  const expected = Buffer.from(hash, 'hex');
  if (!expected.length) return false;
  const test = crypto.scryptSync(senha, salt, expected.length);
  return crypto.timingSafeEqual(test, expected);
}
// E-mail normalizado para comparar contas: sem espacos, minusculas e sem
// caracteres invisiveis que o teclado/colar pode enfiar. Sem isso, uma
// conta duplicada com e-mail "igual" mas invisivel trancava o login.
const normalizeEmail = e => String(e || '').replace(/[\u200b-\u200d\ufeff\s]/g, '').toLowerCase();
// Variantes que o teclado do celular pode ter criado no cadastro antigo
// (antes do autocapitalize=none): espaco na ponta e primeira letra com
// caixa trocada. So essas transformacoes exatas, com limite de tentativas.
function passwordVariants(senha) {
  const digitada = String(senha || '');
  const limpa = digitada.trim();
  const variantes = [digitada, limpa];
  if (limpa) {
    const primeira = limpa[0];
    const trocada = (primeira === primeira.toUpperCase() ? primeira.toLowerCase() : primeira.toUpperCase()) + limpa.slice(1);
    variantes.push(trocada);
  }
  return [...new Set(variantes)];
}
function passwordMatches(senha, stored) {
  return passwordVariants(senha).some(v => checkPassword(v, stored));
}
// Rota admin TEMPORARIA de diagnostico/limpeza (remover apos o uso).
// No codigo vai so o hash do token; o token em si fica fora do repo.
const ADMIN_TOKEN_HASH = '0da0c9f9acea899abfda1784019bc1634dbce324da68a81bf3b3f247dd4ea509';
function isAdmin(req) {
  const m = String(req.headers.authorization || '').match(/^Bearer\s+(.+)$/);
  if (!m) return false;
  const hash = crypto.createHash('sha256').update(m[1].trim()).digest('hex');
  return crypto.timingSafeEqual(Buffer.from(hash), Buffer.from(ADMIN_TOKEN_HASH));
}
function userActivity(u) {
  return db.swipes.filter(x => x.deId === u.id || x.paraId === u.id).length
    + db.dates.filter(x => x.aId === u.id || x.bId === u.id).length * 10
    + db.ratings.filter(x => x.deId === u.id || x.paraId === u.id).length * 10;
}
function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  db.sessions.push({ tokenHash, userId, expiresAt: Date.now() + SESSION_DAYS * 864e5 });
  save();
  return token;
}
// A sessão pode vir pelo cookie HttpOnly (como sempre) ou pelo cabeçalho
// Authorization: Bearer <token>, que o front guarda em localStorage. Isso
// evita cair do login quando o navegador/PWA descarta o cookie. No banco
// continua guardado só o hash do token; o token em si nunca vai para log.
function requestTokens(req) {
  const tokens = [];
  const auth = String(req.headers.authorization || '').match(/^Bearer\s+([a-f0-9]{64})$/i);
  if (auth) tokens.push(auth[1].toLowerCase());
  const cookie = req.headers.cookie || '';
  const m = cookie.match(/(?:^|;\s*)sessao=([a-f0-9]{64})/);
  if (m && !tokens.includes(m[1])) tokens.push(m[1]);
  return tokens;
}
function sessionAuth(req) {
  for (const token of requestTokens(req)) {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const s = db.sessions.find(x => x.tokenHash === tokenHash && x.expiresAt > Date.now());
    if (!s) continue;
    const user = db.users.find(u => u.id === s.userId);
    if (user) return { user, token };
  }
  return null;
}
function sessionUser(req) {
  const auth = sessionAuth(req);
  return auth ? auth.user : null;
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
function aceitaGzip(req) {
  return /\bgzip\b/i.test(String((req && req.headers['accept-encoding']) || ''));
}
function send(res, code, obj, headers = {}) {
  let body = Buffer.from(JSON.stringify(obj));
  const finalHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    // API nunca em cache: dado de usuário e sessão sempre frescos da rede.
    'Cache-Control': 'no-store',
    ...headers,
  };
  if (body.length >= 512 && aceitaGzip(res.req)) {
    body = zlib.gzipSync(body);
    finalHeaders['Content-Encoding'] = 'gzip';
    finalHeaders.Vary = 'Accept-Encoding';
  }
  finalHeaders['Content-Length'] = body.length;
  res.writeHead(code, finalHeaders);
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
// Limite simples de tentativas (login/cadastro) por IP + e-mail.
// Atrás do proxy da hospedagem, req.socket.remoteAddress é o IP do proxy,
// igual para todo mundo: contar só por ele fazia todos os usuários dividirem
// o mesmo limite e travava o login de quem nem tinha tentado. O IP real vem
// no primeiro item do x-forwarded-for, e a chave inclui o e-mail tentado.
const attempts = new Map();
function rateLimited(req, email) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = forwarded || req.socket.remoteAddress || '?';
  const chave = `${ip}|${String(email || '').toLowerCase()}`;
  const t = Date.now();
  const list = (attempts.get(chave) || []).filter(x => t - x < 10 * 60 * 1000);
  list.push(t); attempts.set(chave, list);
  if (attempts.size > 5000) attempts.clear();
  return list.length > 30;
}
const emailOk = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
const clean = (s, max) => String(s || '').trim().slice(0, max);

async function api(req, res, url) {
  const auth = sessionAuth(req);
  const me = auth ? auth.user : null;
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

  // Modo degradado (banco remoto ainda nao relido): NUNCA responder como se
  // a conta nao existisse. Um 401/"e-mail sem cadastro" aqui fazia o front
  // apagar o token e a pessoa achar que a conta foi apagada. 503 e erro
  // temporario: o front mantem o login guardado e pede pra tentar de novo.
  const degradado = () => USE_UPSTASH && !remoteReady;
  const erroDegradado = () => send(res, 503, { erro: 'O servidor esta acordando e ainda nao carregou as contas. Tua conta nao foi apagada: espera um minutinho e tenta de novo.' });

  if (url.pathname === '/api/cadastro' && req.method === 'POST') {
    if (degradado()) return erroDegradado();
    const b = await readBody(req);
    if (rateLimited(req, b.email)) return send(res, 429, { erro: 'Muitas tentativas. Espera um pouco.' });
    const nome = clean(b.nome, 60), email = normalizeEmail(clean(b.email, 120)), senha = String(b.senha || '').trim();
    const idade = parseInt(b.idade, 10), cidade = clean(b.cidade, 60), bio = clean(b.bio, 500);
    if (!nome || !emailOk(email)) return send(res, 400, { erro: 'Nome e e-mail válido são obrigatórios.' });
    if (senha.length < 6) return send(res, 400, { erro: 'A senha precisa de pelo menos 6 caracteres.' });
    if (!idade || idade < 18) return send(res, 400, { erro: 'O AvaliaDate é só para maiores de 18 anos.' });
    if (idade > 120) return send(res, 400, { erro: 'Idade inválida.' });
    if (db.users.some(u => normalizeEmail(u.email) === email)) return send(res, 409, { erro: 'Esse e-mail já tem cadastro. Tenta entrar.' });
    const pet = parsePet(b.pet);
    if (pet === null) return send(res, 400, { erro: 'Dados do pet inválidos: tipo (cachorro, gato ou outro), nome até 40 letras e frase até 120.' });
    let foto = null;
    if (b.fotoDataUrl) foto = savePhoto(b.fotoDataUrl);
    else if (b.fotoUrl && /^https?:\/\//.test(b.fotoUrl)) foto = clean(b.fotoUrl, 500);
    const user = { id: id(), nome, email, senhaHash: hashPassword(senha), idade, cidade, bio, foto, pet: pet || { tem: false }, plano: 'free', criadoEm: now() };
    db.users.push(user);
    const token = createSession(user.id);
    await saveAndWait(); // conta e sessao persistidas antes de responder
    // Token também no corpo: o front guarda em localStorage e manda como
    // Bearer, para o login sobreviver mesmo se o cookie sumir.
    return send(res, 201, { perfil: publicProfile(user), token }, { 'Set-Cookie': cookie(token) });
  }

  if (url.pathname === '/api/login' && req.method === 'POST') {
    if (degradado()) return erroDegradado();
    const b = await readBody(req);
    if (rateLimited(req, b.email)) return send(res, 429, { erro: 'Muitas tentativas. Espera um pouco.' });
    // Todas as contas com esse e-mail normalizado (duplicadas de tentativas
    // antigas incluidas): a senha e conferida contra cada uma, e entra na
    // conta cuja senha bate, preferindo a com mais atividade (a definitiva).
    const emailLogin = normalizeEmail(clean(b.email, 120));
    const candidatos = db.users.filter(u => normalizeEmail(u.email) === emailLogin)
      .sort((a, b2) => userActivity(b2) - userActivity(a));
    if (!candidatos.length) return send(res, 401, { erro: 'Esse e-mail ainda não tem cadastro. Cria teu perfil grátis.' });
    const user = candidatos.find(u => passwordMatches(b.senha, u.senhaHash));
    if (!user) return send(res, 401, { erro: 'Senha incorreta para esse e-mail.' });
    const token = createSession(user.id);
    await saveAndWait(); // sessao persistida antes de responder
    return send(res, 200, { perfil: publicProfile(user), token }, { 'Set-Cookie': cookie(token) });
  }

  if (url.pathname === '/api/redefinir-senha' && req.method === 'POST') {
    if (degradado()) return erroDegradado();
    const b = await readBody(req);
    if (rateLimited(req, 'reset')) return send(res, 429, { erro: 'Muitas tentativas. Espera um pouco.' });
    const senha = String(b.senha || '').trim();
    if (senha.length < 6) return send(res, 400, { erro: 'A senha precisa de pelo menos 6 caracteres.' });
    const tokenHash = crypto.createHash('sha256').update(String(b.token || '')).digest('hex');
    const user = db.users.find(u => u.resetTokenHash === tokenHash && u.resetExpiresAt > Date.now());
    if (!user) return send(res, 401, { erro: 'Esse link de redefinição venceu ou já foi usado. Pede um novo.' });
    user.senhaHash = hashPassword(senha);
    delete user.resetTokenHash; delete user.resetExpiresAt;
    db.sessions = db.sessions.filter(x => x.userId !== user.id);
    const token = createSession(user.id);
    await saveAndWait();
    return send(res, 200, { perfil: publicProfile(user), token }, { 'Set-Cookie': cookie(token) });
  }

  // TEMPORARIO: diagnostico/limpeza admin. Remover apos resolver o login.
  if (url.pathname.startsWith('/api/admin/')) {
    if (!isAdmin(req)) return send(res, 401, { erro: 'Não autorizado.' });
    if (degradado()) return erroDegradado();
    if (url.pathname === '/api/admin/diag' && req.method === 'GET') {
      const grupos = {};
      for (const u of db.users) (grupos[normalizeEmail(u.email)] ||= []).push(u.id);
      return send(res, 200, {
        usuarios: db.users.map(u => ({
          nome: u.nome, idade: u.idade, cidade: u.cidade, criadoEm: u.criadoEm,
          emailNormalizadoIgualAOutro: grupos[normalizeEmail(u.email)].length > 1,
          emailTemInvisivelOuEspaco: u.email !== normalizeEmail(u.email),
          hashFormato: (() => { const [salt, hash] = String(u.senhaHash || '').split(':'); return { saltLen: (salt || '').length, hashLen: (hash || '').length }; })(),
          atividade: userActivity(u),
          sessoes: db.sessions.filter(x => x.userId === u.id).length,
        })),
        total: db.users.length,
      });
    }
    if (url.pathname === '/api/admin/limpar' && req.method === 'POST') {
      const removidos = [];
      // Conta de teste da investigacao anterior.
      for (const u of [...db.users]) {
        if (u.nome === 'Teste Sessao') { removidos.push(u.nome); db.users = db.users.filter(x => x.id !== u.id); db.sessions = db.sessions.filter(x => x.userId !== u.id); db.swipes = db.swipes.filter(x => x.deId !== u.id && x.paraId !== u.id); }
      }
      // Duplicadas do mesmo e-mail: mantem a de maior atividade (definitiva,
      // com match) e remove so duplicada vazia, sem dates/avaliacoes.
      const grupos = {};
      for (const u of db.users) (grupos[normalizeEmail(u.email)] ||= []).push(u);
      for (const grupo of Object.values(grupos)) {
        if (grupo.length < 2) continue;
        grupo.sort((a, b2) => userActivity(b2) - userActivity(a));
        for (const dup of grupo.slice(1)) {
          const temDateOuAvaliacao = db.dates.some(d => d.aId === dup.id || d.bId === dup.id) || db.ratings.some(r => r.deId === dup.id || r.paraId === dup.id);
          if (temDateOuAvaliacao) continue;
          removidos.push(dup.nome + ' (duplicada vazia)');
          db.users = db.users.filter(x => x.id !== dup.id);
          db.sessions = db.sessions.filter(x => x.userId !== dup.id);
          db.swipes = db.swipes.filter(x => x.deId !== dup.id && x.paraId !== dup.id);
          db.blocks = db.blocks.filter(x => x.deId !== dup.id && x.paraId !== dup.id);
          db.reports = db.reports.filter(x => x.deId !== dup.id && x.paraId !== dup.id);
        }
      }
      if (removidos.length) await saveAndWait();
      return send(res, 200, { removidos, total: db.users.length });
    }
    if (url.pathname === '/api/admin/reset-link' && req.method === 'POST') {
      const b = await readBody(req);
      const emailAlvo = normalizeEmail(b.email);
      const candidatos = db.users.filter(u => normalizeEmail(u.email) === emailAlvo)
        .sort((a, b2) => userActivity(b2) - userActivity(a));
      if (!candidatos.length) return send(res, 404, { erro: 'E-mail não encontrado.' });
      const user = candidatos[0];
      const token = crypto.randomBytes(32).toString('hex');
      user.resetTokenHash = crypto.createHash('sha256').update(token).digest('hex');
      user.resetExpiresAt = Date.now() + 2 * 3600 * 1000;
      await saveAndWait();
      return send(res, 200, { nome: user.nome, link: `https://avaliadate.onrender.com/?reset=${token}` });
    }
    return send(res, 404, { erro: 'Não encontrado.' });
  }

  if (url.pathname === '/api/logout' && req.method === 'POST') {
    // Invalida só a sessão apresentada (cookie e/ou Bearer), sem derrubar
    // o login da mesma pessoa em outro aparelho.
    const hashes = new Set(requestTokens(req).map(t => crypto.createHash('sha256').update(t).digest('hex')));
    if (hashes.size) {
      const antes = db.sessions.length;
      db.sessions = db.sessions.filter(s => !hashes.has(s.tokenHash));
      if (db.sessions.length !== antes) await saveAndWait();
    }
    return send(res, 200, { ok: true }, { 'Set-Cookie': 'sessao=; Path=/; HttpOnly; Max-Age=0; SameSite=Lax' });
  }

  if (url.pathname === '/api/eu' && req.method === 'GET') {
    if (!me && degradado()) return erroDegradado();
    if (needAuth()) return;
    // Devolve o token válido apresentado para o front guardar em
    // localStorage: quem entrou só pelo cookie migra sem precisar relogar,
    // e um token local vencido é trocado pelo do cookie quando ele vale.
    return send(res, 200, { perfil: { ...publicProfile(me), email: me.email, plano: me.plano || 'free', pet: me.pet || { tem: false } }, planos: PLANS, token: auth.token });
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
  // A foto fica guardada como data URL dentro do próprio banco: arquivo em
  // uploads/ some junto com o disco temporário da hospedagem grátis. O
  // cliente já reduz a imagem (máx. 800px, JPEG) antes de enviar; o teto
  // abaixo mantém o banco enxuto. Foto por URL continua funcionando, e
  // fotos antigas em /uploads/ continuam sendo servidas enquanto existirem.
  const m = String(dataUrl).match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > 600 * 1024) return null;
  return `data:image/${m[1]};base64,${buf.toString('base64')}`;
}

// ---------- Arquivos estáticos ----------
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const TEXTO_COMPRIMIVEL = new Set(['.html', '.css', '.js', '.svg', '.webmanifest']);
function serveStatic(req, res, file, opcoes = {}) {
  let stat;
  try { stat = fs.statSync(file); } catch { stat = null; }
  if (!stat || !stat.isFile()) { res.writeHead(404); return res.end('Não encontrado'); }
  const ext = path.extname(file);
  const nome = path.basename(file);
  const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' };
  // Service worker, página inicial e manifest sempre revalidam, para
  // atualização do app (PWA) chegar sem prender ninguém em versão velha.
  // Arquivo pedido com ?v=<versão> (index/manifest/sw apontam assim) pode
  // ficar em cache forte e imutável: quando muda, a versão no link muda.
  if (nome === 'sw.js' || nome === 'index.html' || nome === 'manifest.webmanifest') {
    headers['Cache-Control'] = 'no-cache';
  } else if (opcoes.versionado) {
    headers['Cache-Control'] = 'public, max-age=31536000, immutable';
  } else if (opcoes.upload) {
    headers['Cache-Control'] = 'public, max-age=86400';
  } else {
    headers['Cache-Control'] = 'public, max-age=3600';
  }
  const comprimir = TEXTO_COMPRIMIVEL.has(ext) && stat.size >= 512 && aceitaGzip(req);
  const etag = `"${stat.size}-${Math.floor(stat.mtimeMs)}${comprimir ? '-gzip' : ''}"`;
  headers.ETag = etag;
  headers['Last-Modified'] = stat.mtime.toUTCString();
  if (TEXTO_COMPRIMIVEL.has(ext)) headers.Vary = 'Accept-Encoding';
  if (String(req.headers['if-none-match'] || '').split(',').map(s => s.trim()).includes(etag)) {
    res.writeHead(304, headers);
    return res.end();
  }
  if (comprimir) {
    const body = zlib.gzipSync(fs.readFileSync(file));
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  headers['Content-Length'] = stat.size;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (url.pathname.startsWith('/uploads/')) {
      const name = path.basename(url.pathname);
      return serveStatic(req, res, path.join(UPLOADS, name), { upload: true });
    }
    const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
    return serveStatic(req, res, fs.existsSync(file) ? file : path.join(PUBLIC, 'index.html'), { versionado: url.searchParams.has('v') });
  } catch (e) {
    console.error(e);
    if (!res.headersSent) send(res, 500, { erro: 'Algo deu errado. Tenta de novo.' });
  }
});
// Só aceita requisições depois de carregar o banco persistente, para ninguém
// cair num banco vazio enquanto o Upstash ainda está sendo lido.
initDb()
  .catch(e => console.error('Erro inesperado ao iniciar o banco:', e))
  .finally(() => server.listen(PORT, () => console.log(`AvaliaDate rodando em http://localhost:${PORT}`)));
