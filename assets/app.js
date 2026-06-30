/* =========================================================
   LIVRO — núcleo de dados (app.js)
   Tudo persistido em localStorage. Estrutura pensada para
   um dia ser substituída por chamadas a um backend real
   (ex: Supabase) sem mudar o resto das páginas.
   ========================================================= */

const DB_KEY = 'livro_db_v1';
const SESSION_KEY = 'livro_session_v1';
const THEME_KEY = 'livro_theme_v1';
const TRIAL_DAYS = 7;
const FREE_ITEM_LIMIT = 1;

/* ---------------------------------------------------------
   pagamento (Cakto)

   Quando você criar o produto na Cakto, copie o link de checkout
   dele (algo como "https://pay.cakto.com.br/xxxxxxx") e cole aqui
   entre as aspas. Enquanto este valor estiver vazio (''), o botão
   de assinar continua em modo de SIMULAÇÃO — ou seja, libera o
   plano pago direto no navegador, sem nenhuma cobrança real,
   só para testes.

   Importante: colar o link aqui faz o botão abrir o checkout de
   verdade (a pessoa poderá pagar). Mas isso, por si só, AINDA NÃO
   libera o plano pago automaticamente dentro do app — para isso
   acontecer de forma automática e seguir, é necessário configurar
   o Webhook da Cakto apontando para um backend (ver README.md,
   seção "Próximos passos: pagamento real").
   --------------------------------------------------------- */
const CAKTO_CHECKOUT_URL = ''; // ex: 'https://pay.cakto.com.br/abc123xyz'

/* ---------------------------------------------------------
   temas (paletas de cor)
   --------------------------------------------------------- */
const THEMES = [
  { id: 'esmeralda', name: 'Esmeralda', desc: 'Ledger clássico', colors: ['#34C77B', '#D9A441'] },
  { id: 'azul', name: 'Azul', desc: 'Tech e confiança', colors: ['#3DA8F5', '#D9A441'] },
  { id: 'roxo', name: 'Roxo', desc: 'Premium e criativo', colors: ['#A875F5', '#E8A23D'] },
  { id: 'ambar', name: 'Âmbar', desc: 'Energia e varejo', colors: ['#F0973D', '#F5C94B'] },
];

function getTheme() {
  return localStorage.getItem(THEME_KEY) || 'esmeralda';
}

function applyTheme(themeId) {
  const valid = THEMES.some(t => t.id === themeId) ? themeId : 'esmeralda';
  if (valid === 'esmeralda') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', valid);
  }
  localStorage.setItem(THEME_KEY, valid);
}

/* aplica o tema salvo imediatamente (antes do resto do app rodar),
   para evitar "flash" da paleta padrão antes da troca */
applyTheme(getTheme());

/* ---------------------------------------------------------
   estado inicial do banco (somente na primeira execução)
   --------------------------------------------------------- */
function seedDb() {
  return {
    users: [],
    items: {}, // userId -> [{id, name, desc, cost, price, sold, createdAt}]
    sales: {}, // userId -> [{id, itemId, itemName, price, cost, date}]
    expenses: {}, // userId -> [{id, name, value, date}]
    goals: {}, // userId -> monthlyGoal (number)
    subscriptions: {}, // userId -> [{id, itemId, monthlyValue, billingDay, active, ...}]
    fixedExpenses: {}, // userId -> [{id, name, value, billingDay, active, ...}]
  };
}

function getDb() {
  const raw = localStorage.getItem(DB_KEY);
  let db;
  if (!raw) {
    db = seedDb();
  } else {
    try {
      db = JSON.parse(raw);
    } catch (e) {
      db = seedDb();
    }
  }
  // migração segura: garante que bancos criados em versões anteriores
  // do app ganhem as novas coleções sem perder os dados existentes.
  let migrated = false;
  if (!db.expenses) { db.expenses = {}; migrated = true; }
  if (!db.goals) { db.goals = {}; migrated = true; }
  if (!db.subscriptions) { db.subscriptions = {}; migrated = true; }
  if (!db.fixedExpenses) { db.fixedExpenses = {}; migrated = true; }
  if (migrated) saveDb(db);
  return db;
}

function saveDb(db) {
  localStorage.setItem(DB_KEY, JSON.stringify(db));
}

/* ---------------------------------------------------------
   autenticação e sessão
   Migrado para assets/supabase-auth.js — as funções
   getCurrentUser(), login(), signup(), logout() agora usam o
   Supabase Auth de verdade em vez de localStorage.
   Esse arquivo precisa ser incluído ANTES deste (app.js) em
   toda página, e initKontaAuth() precisa ser chamado e aguardado
   (await) antes de qualquer chamada a getCurrentUser().
   --------------------------------------------------------- */

/* ---------------------------------------------------------
   foto de perfil do usuário
   Guardada como data URL (base64) direto no registro do
   usuário, já que não há backend/storage de arquivos.
   --------------------------------------------------------- */
const MAX_AVATAR_DIMENSION = 256; // px — redimensiona antes de salvar para não inchar o banco

async function setUserAvatar(userId, dataUrl) {
  const { error } = await supabaseClient
    .from('profiles')
    .update({ avatar_url: dataUrl })
    .eq('id', userId);
  if (error) {
    console.error('Erro ao salvar foto de perfil:', error);
    return false;
  }
  if (kontaAuthCache.user && kontaAuthCache.user.id === userId) {
    kontaAuthCache.user.avatar = dataUrl;
  }
  return true;
}

async function removeUserAvatar(userId) {
  const { error } = await supabaseClient
    .from('profiles')
    .update({ avatar_url: null })
    .eq('id', userId);
  if (error) {
    console.error('Erro ao remover foto de perfil:', error);
    return false;
  }
  if (kontaAuthCache.user && kontaAuthCache.user.id === userId) {
    kontaAuthCache.user.avatar = null;
  }
  return true;
}

/* lê um arquivo de imagem escolhido pelo usuário, redimensiona
   (mantendo proporção, lado maior = MAX_AVATAR_DIMENSION) e
   retorna uma Promise com o data URL final em JPEG comprimido. */
function readAndResizeImage(file) {
  return new Promise((resolve, reject) => {
    if (!file || !file.type.startsWith('image/')) {
      reject(new Error('Selecione um arquivo de imagem válido.'));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      reject(new Error('A imagem precisa ter no máximo 8MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não foi possível ler o arquivo.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Não foi possível carregar essa imagem.'));
      img.onload = () => {
        let { width, height } = img;
        const scale = Math.min(1, MAX_AVATAR_DIMENSION / Math.max(width, height));
        width = Math.round(width * scale);
        height = Math.round(height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

/* ---------------------------------------------------------
   plano / trial

   Modelo:
   - paid: acesso total, sempre.
   - trial (7 dias após o cadastro): acesso total, temporário.
   - free (após o trial, sem pagar): plano gratuito permanente,
     limitado a FREE_ITEM_LIMIT item(ns) cadastrado(s).
   --------------------------------------------------------- */
function getPlanStatus(user) {
  if (!user) {
    return { isAdmin: false, isPaid: false, isTrial: false, isFree: true, daysLeft: 0, itemLimit: FREE_ITEM_LIMIT };
  }
  if (user.plan === 'paid') {
    return { isAdmin: false, isPaid: true, isTrial: false, isFree: false, daysLeft: Infinity, itemLimit: Infinity };
  }
  // ainda no trial?
  const start = new Date(user.trialStart);
  const now = new Date();
  const diffDays = (now - start) / (1000 * 60 * 60 * 24);
  const daysLeft = Math.max(0, Math.ceil(TRIAL_DAYS - diffDays));
  const inTrial = diffDays < TRIAL_DAYS;
  if (inTrial) {
    return { isAdmin: false, isPaid: false, isTrial: true, isFree: false, daysLeft, itemLimit: Infinity };
  }
  // trial acabou: plano grátis permanente, limitado
  return { isAdmin: false, isPaid: false, isTrial: false, isFree: true, daysLeft: 0, itemLimit: FREE_ITEM_LIMIT };
}

async function upgradeToPaid(userId) {
  const { error } = await supabaseClient
    .from('profiles')
    .update({ plan: 'paid' })
    .eq('id', userId);
  if (error) {
    console.error('Erro ao atualizar plano:', error);
    return false;
  }
  if (kontaAuthCache.user && kontaAuthCache.user.id === userId) {
    kontaAuthCache.user.plan = 'paid';
  }
  return true;
}

/* ---------------------------------------------------------
   itens (produtos/serviços do usuário)
   --------------------------------------------------------- */
function getItems(userId) {
  const db = getDb();
  return db.items[userId] || [];
}

function addItem(userId, { name, desc, cost, price }) {
  const db = getDb();
  if (!db.items[userId]) db.items[userId] = [];
  const item = {
    id: 'i_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim(),
    desc: desc.trim(),
    cost: parseFloat(cost) || 0,
    price: parseFloat(price) || 0,
    sold: 0,
    createdAt: new Date().toISOString(),
  };
  db.items[userId].push(item);
  saveDb(db);
  return item;
}

function updateItem(userId, itemId, fields) {
  const db = getDb();
  const list = db.items[userId] || [];
  const item = list.find(i => i.id === itemId);
  if (!item) return null;
  Object.assign(item, fields);
  saveDb(db);
  return item;
}

function deleteItem(userId, itemId) {
  const db = getDb();
  db.items[userId] = (db.items[userId] || []).filter(i => i.id !== itemId);
  saveDb(db);
}

/* ---------------------------------------------------------
   vendas (faturamento)
   --------------------------------------------------------- */
function getSales(userId) {
  const db = getDb();
  return db.sales[userId] || [];
}

/* gera N parcelas padrão: valor dividido igualmente, datas mensais
   (30, 60, 90... dias a partir de hoje). O resultado é só um ponto
   de partida — a UI permite editar cada data e valor manualmente. */
function generateDefaultInstallments(totalValue, count) {
  const n = Math.max(2, Math.min(24, Math.floor(count) || 2));
  const base = Math.floor((totalValue / n) * 100) / 100;
  const installments = [];
  let allocated = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date();
    d.setDate(d.getDate() + 30 * (i + 1));
    // a última parcela absorve a diferença de arredondamento
    const value = i === n - 1 ? Math.round((totalValue - allocated) * 100) / 100 : base;
    allocated += value;
    installments.push({ date: d.toISOString().slice(0, 10), value });
  }
  return installments;
}

/* aplica um desconto em R$ ou % sobre um valor base.
   discount = { type: 'percent'|'fixed', value: number } ou null */
function applyDiscount(baseValue, discount) {
  if (!discount || !discount.value) return baseValue;
  let result = baseValue;
  if (discount.type === 'percent') {
    result = baseValue * (1 - Math.min(100, Math.max(0, discount.value)) / 100);
  } else {
    result = baseValue - Math.max(0, discount.value);
  }
  return Math.max(0, Math.round(result * 100) / 100);
}

/* registra uma venda. Aceita parâmetros posicionais (compatibilidade)
   ou um objeto de opções como 5º argumento:
   { receiveDate, installments, discount, isSubscription, subscriptionDay }
   discount: { type: 'percent'|'fixed', value: number } */
function registerSale(userId, itemId, quantity = 1, receiveDateArg = null, opts = null) {
  const qty = Math.max(1, Math.floor(quantity) || 1);
  const db = getDb();
  const item = (db.items[userId] || []).find(i => i.id === itemId);
  if (!item) return null;
  if (!db.sales[userId]) db.sales[userId] = [];

  // suporta tanto a forma antiga (installments como array no 5º arg)
  // quanto a nova (objeto de opções no 5º arg)
  let receiveDate = receiveDateArg;
  let installments = null;
  let discount = null;
  let isSubscription = false;
  let subscriptionDay = null;

  if (Array.isArray(opts)) {
    installments = opts; // chamada antiga: opts é o array de parcelas
  } else if (opts && typeof opts === 'object') {
    installments = opts.installments || null;
    discount = opts.discount || null;
    isSubscription = !!opts.isSubscription;
    subscriptionDay = opts.subscriptionDay || null;
  }

  const now = new Date();
  const grossTotal = item.price * qty; // valor antes do desconto
  const discountedTotal = applyDiscount(grossTotal, discount);
  const discountRatio = grossTotal > 0 ? discountedTotal / grossTotal : 1;
  const createdSales = [];

  // ---- assinatura mensal: gera a primeira cobrança agora e marca
  // o item como recorrente; as próximas cobranças são geradas
  // automaticamente (ver generateDueSubscriptionCharges) ----
  if (isSubscription) {
    const day = subscriptionDay || now.getDate();
    item.sold = (item.sold || 0) + qty;
    const subId = 'sub_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    if (!db.subscriptions) db.subscriptions = {};
    if (!db.subscriptions[userId]) db.subscriptions[userId] = [];
    db.subscriptions[userId].push({
      id: subId,
      itemId: item.id,
      itemName: item.name,
      monthlyValue: discountedTotal,
      monthlyCost: item.cost * qty * discountRatio,
      billingDay: Math.min(28, Math.max(1, day)),
      startDate: now.toISOString(),
      active: true,
      lastChargeDate: null,
    });
    const sale = {
      id: 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      itemId: item.id,
      itemName: item.name,
      price: discountedTotal,
      cost: item.cost * qty * discountRatio,
      date: now.toISOString(),
      receiveDate: now.toISOString(),
      subscriptionId: subId,
      discount: discount || null,
    };
    db.sales[userId].push(sale);
    createdSales.push(sale);
    saveDb(db);
    return {
      sales: createdSales,
      quantity: qty,
      itemName: item.name,
      totalValue: discountedTotal,
      receiveDate: now.toISOString(),
      isSubscription: true,
      subscriptionId: subId,
    };
  }

  // ---- venda parcelada: cada parcela = 1 registro de venda com sua
  // própria data e valor, agrupados por installmentGroup ----
  if (Array.isArray(installments) && installments.length > 0) {
    const totalValue = installments.reduce((s, i) => s + i.value, 0);
    const totalCost = item.cost * qty * discountRatio;
    const groupId = 'g_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    item.sold = (item.sold || 0) + qty;

    installments.forEach((inst, idx) => {
      const instDate = new Date(inst.date);
      if (instDate < now) instDate.setTime(now.getTime());
      // o custo é distribuído proporcionalmente ao valor de cada parcela
      const instCost = totalValue > 0 ? totalCost * (inst.value / totalValue) : 0;
      const sale = {
        id: 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '_' + idx,
        itemId: item.id,
        itemName: item.name,
        price: inst.value,
        cost: instCost,
        date: now.toISOString(),
        receiveDate: instDate.toISOString(),
        installmentGroup: groupId,
        installmentIndex: idx + 1,
        installmentTotal: installments.length,
        discount: discount || null,
      };
      db.sales[userId].push(sale);
      createdSales.push(sale);
    });
    saveDb(db);
    return {
      sales: createdSales,
      quantity: qty,
      itemName: item.name,
      totalValue,
      receiveDate: installments[0].date,
      installments: true,
    };
  }

  // ---- venda à vista (hoje ou data futura única) ----
  // se não especificado, o dinheiro cai hoje (mesma data/hora da venda)
  const finalReceiveDate = receiveDate ? new Date(receiveDate) : now;
  // a data de recebimento não pode ser anterior à data da venda
  if (finalReceiveDate < now) finalReceiveDate.setTime(now.getTime());

  const perUnitPrice = discountedTotal / qty;
  const perUnitCost = (item.cost * discountRatio);
  for (let i = 0; i < qty; i++) {
    item.sold = (item.sold || 0) + 1;
    const sale = {
      id: 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '_' + i,
      itemId: item.id,
      itemName: item.name,
      price: perUnitPrice,
      cost: perUnitCost,
      date: now.toISOString(), // quando a venda foi feita
      receiveDate: finalReceiveDate.toISOString(), // quando o dinheiro cai
      discount: discount || null,
    };
    db.sales[userId].push(sale);
    createdSales.push(sale);
  }
  saveDb(db);
  return {
    sales: createdSales,
    quantity: qty,
    itemName: item.name,
    totalValue: discountedTotal,
    receiveDate: finalReceiveDate.toISOString(),
  };
}

/* ---------------------------------------------------------
   assinaturas mensais recorrentes
   --------------------------------------------------------- */
function getSubscriptions(userId) {
  const db = getDb();
  return (db.subscriptions && db.subscriptions[userId]) || [];
}

function cancelSubscription(userId, subscriptionId) {
  const db = getDb();
  const subs = (db.subscriptions && db.subscriptions[userId]) || [];
  const sub = subs.find(s => s.id === subscriptionId);
  if (!sub) return false;
  sub.active = false;
  saveDb(db);
  return true;
}

/* percorre as assinaturas ativas e gera as cobranças (vendas) de
   todos os meses já vencidos desde a última cobrança registrada.
   Chamada automaticamente ao carregar o app (renderShell), assim
   o histórico fica sempre em dia mesmo sem um processo em segundo
   plano — cada acesso "recupera o tempo perdido". */
function generateDueSubscriptionCharges(userId) {
  const db = getDb();
  const subs = (db.subscriptions && db.subscriptions[userId]) || [];
  if (subs.length === 0) return 0;
  const now = new Date();
  let chargesCreated = 0;

  subs.forEach(sub => {
    if (!sub.active) return;
    let cursor = sub.lastChargeDate ? new Date(sub.lastChargeDate) : new Date(sub.startDate);

    // avança mês a mês até alcançar o mês atual, gerando 1 cobrança por mês vencido
    while (true) {
      const next = new Date(cursor);
      next.setMonth(next.getMonth() + 1);
      next.setDate(Math.min(sub.billingDay, daysInMonth(next.getFullYear(), next.getMonth())));
      if (next > now) break;

      if (!db.sales[userId]) db.sales[userId] = [];
      const sale = {
        id: 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6) + '_sub',
        itemId: sub.itemId,
        itemName: sub.itemName,
        price: sub.monthlyValue,
        cost: sub.monthlyCost,
        date: next.toISOString(),
        receiveDate: next.toISOString(),
        subscriptionId: sub.id,
      };
      db.sales[userId].push(sale);
      sub.lastChargeDate = next.toISOString();
      cursor = next;
      chargesCreated++;
    }
  });

  if (chargesCreated > 0) saveDb(db);
  return chargesCreated;
}

function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

function undoLastSale(userId, itemId, quantity = 1) {
  const qty = Math.max(1, Math.floor(quantity) || 1);
  const db = getDb();
  const sales = db.sales[userId] || [];
  const item = (db.items[userId] || []).find(i => i.id === itemId);

  // encontra a venda mais recente desse item
  let lastIdx = -1;
  for (let i = sales.length - 1; i >= 0; i--) {
    if (sales[i].itemId === itemId) { lastIdx = i; break; }
  }
  if (lastIdx === -1) return false;
  const lastSale = sales[lastIdx];

  // cobranças de assinatura não são "desfeitas" como uma venda comum —
  // o usuário deve cancelar a assinatura na página de Itens/Assinaturas
  if (lastSale.subscriptionId) return false;

  // se a venda mais recente faz parte de um parcelamento, remove
  // o grupo inteiro de uma vez (mais intuitivo que parcela por parcela)
  if (lastSale.installmentGroup) {
    const groupId = lastSale.installmentGroup;
    const before = sales.length;
    db.sales[userId] = sales.filter(s => s.installmentGroup !== groupId);
    const removedCount = before - db.sales[userId].length;
    if (item && item.sold > 0) item.sold = Math.max(0, item.sold - 1);
    saveDb(db);
    return removedCount;
  }

  // venda simples: remove uma unidade por vez, até `qty`
  let removed = 0;
  for (let n = 0; n < qty; n++) {
    let idx = -1;
    for (let i = sales.length - 1; i >= 0; i--) {
      if (sales[i].itemId === itemId) { idx = i; break; }
    }
    if (idx === -1) break;
    if (sales[idx].installmentGroup) break; // não mistura com parcelamentos anteriores
    sales.splice(idx, 1);
    if (item && item.sold > 0) item.sold -= 1;
    removed++;
  }
  if (removed === 0) return false;
  saveDb(db);
  return removed;
}

/* ---------------------------------------------------------
   despesas (custos fixos/gerais do negócio)

   Duas naturezas, escolhidas pelo usuário ao cadastrar:
   - "fixa": repete todo mês automaticamente com o mesmo valor
     (ex: aluguel). Fica guardada em db.fixedExpenses e gera um
     lançamento em db.expenses a cada mês vencido, de forma
     parecida com as assinaturas de venda.
   - "variavel": um lançamento único daquele mês; no mês seguinte
     o usuário lança de novo manualmente com o valor que quiser
     (ex: compra de matéria-prima).
   --------------------------------------------------------- */
function getExpenses(userId) {
  const db = getDb();
  return db.expenses[userId] || [];
}

function addExpense(userId, { name, value }) {
  const db = getDb();
  if (!db.expenses[userId]) db.expenses[userId] = [];
  const expense = {
    id: 'e_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim(),
    value: parseFloat(value) || 0,
    date: new Date().toISOString(),
    kind: 'variavel',
  };
  db.expenses[userId].push(expense);
  saveDb(db);
  return expense;
}

function deleteExpense(userId, expenseId) {
  const db = getDb();
  db.expenses[userId] = (db.expenses[userId] || []).filter(e => e.id !== expenseId);
  saveDb(db);
}

function getExpensesThisMonth(userId) {
  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  return getExpenses(userId).filter(e => new Date(e.date) >= monthStart);
}

/* ---------------------------------------------------------
   despesas fixas (recorrência mensal automática)
   --------------------------------------------------------- */
function getFixedExpenses(userId) {
  const db = getDb();
  return (db.fixedExpenses && db.fixedExpenses[userId]) || [];
}

function addFixedExpense(userId, { name, value, billingDay }) {
  const db = getDb();
  if (!db.fixedExpenses) db.fixedExpenses = {};
  if (!db.fixedExpenses[userId]) db.fixedExpenses[userId] = [];
  const now = new Date();
  const day = Math.min(28, Math.max(1, parseInt(billingDay, 10) || now.getDate()));

  const fixed = {
    id: 'fx_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: name.trim(),
    value: parseFloat(value) || 0,
    billingDay: day,
    startDate: now.toISOString(),
    active: true,
    lastChargeDate: null,
  };
  db.fixedExpenses[userId].push(fixed);

  // lança a primeira cobrança imediatamente, igual às assinaturas de venda
  if (!db.expenses[userId]) db.expenses[userId] = [];
  const expense = {
    id: 'e_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
    name: fixed.name,
    value: fixed.value,
    date: now.toISOString(),
    kind: 'fixa',
    fixedExpenseId: fixed.id,
  };
  db.expenses[userId].push(expense);
  fixed.lastChargeDate = now.toISOString();

  saveDb(db);
  return fixed;
}

function cancelFixedExpense(userId, fixedExpenseId) {
  const db = getDb();
  const list = (db.fixedExpenses && db.fixedExpenses[userId]) || [];
  const fixed = list.find(f => f.id === fixedExpenseId);
  if (!fixed) return false;
  fixed.active = false;
  saveDb(db);
  return true;
}

/* percorre as despesas fixas ativas e lança as cobranças de todos
   os meses já vencidos desde o último lançamento — mesma lógica
   usada para assinaturas mensais de venda, chamada automaticamente
   ao carregar o app (ver renderShell). */
function generateDueFixedExpenses(userId) {
  const db = getDb();
  const fixedList = (db.fixedExpenses && db.fixedExpenses[userId]) || [];
  if (fixedList.length === 0) return 0;
  const now = new Date();
  let created = 0;

  fixedList.forEach(fixed => {
    if (!fixed.active) return;
    let cursor = fixed.lastChargeDate ? new Date(fixed.lastChargeDate) : new Date(fixed.startDate);

    while (true) {
      const next = new Date(cursor);
      next.setMonth(next.getMonth() + 1);
      next.setDate(Math.min(fixed.billingDay, daysInMonth(next.getFullYear(), next.getMonth())));
      if (next > now) break;

      if (!db.expenses[userId]) db.expenses[userId] = [];
      db.expenses[userId].push({
        id: 'e_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
        name: fixed.name,
        value: fixed.value,
        date: next.toISOString(),
        kind: 'fixa',
        fixedExpenseId: fixed.id,
      });
      fixed.lastChargeDate = next.toISOString();
      cursor = next;
      created++;
    }
  });

  if (created > 0) saveDb(db);
  return created;
}

/* ---------------------------------------------------------
   meta de faturamento mensal
   --------------------------------------------------------- */
function getMonthlyGoal(userId) {
  const db = getDb();
  return db.goals[userId] || 0;
}

function setMonthlyGoal(userId, value) {
  const db = getDb();
  db.goals[userId] = parseFloat(value) || 0;
  saveDb(db);
}

/* ---------------------------------------------------------
   exportação de relatório (CSV)
   --------------------------------------------------------- */
function exportSalesCSV(userId, userName) {
  const sales = getSales(userId).slice().reverse();
  const header = ['Item', 'Data da venda', 'Data do recebimento', 'Custo (R$)', 'Venda (R$)', 'Lucro (R$)'];
  const rows = sales.map(s => [
    s.itemName,
    formatDateTime(s.date),
    formatDateTime(s.receiveDate || s.date),
    s.cost.toFixed(2).replace('.', ','),
    s.price.toFixed(2).replace('.', ','),
    (s.price - s.cost).toFixed(2).replace('.', ','),
  ]);
  const csvLines = [header, ...rows].map(row =>
    row.map(field => `"${String(field).replace(/"/g, '""')}"`).join(';')
  );
  const csvContent = '\uFEFF' + csvLines.join('\r\n'); // BOM para acentuação correta no Excel
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const dateTag = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `relatorio-vendas-${dateTag}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/* ---------------------------------------------------------
   exportação de relatório (PDF)
   Usa jsPDF (carregado via CDN na página de faturamento).
   Desenha um cabeçalho, o gráfico de colunas (replicado em
   vetor) e uma tabela com o histórico de vendas.
   --------------------------------------------------------- */
function exportSalesPDF(userId, userName, chartBuckets) {
  if (typeof window.jspdf === 'undefined') {
    showToast('Não foi possível carregar o gerador de PDF. Verifique sua conexão e tente de novo.', 'error');
    return false;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const margin = 40;
  let y = 50;

  // cores aproximadas do tema esmeralda (PDF não lê variáveis CSS)
  const emerald = [52, 199, 123];
  const dark = [20, 30, 26];
  const gray = [110, 130, 120];

  // cabeçalho
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(...dark);
  doc.text('Relatório de Faturamento', margin, y);
  y += 18;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.setTextColor(...gray);
  const now = new Date();
  doc.text(`Gerado em ${now.toLocaleDateString('pt-BR')} às ${now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} — ${userName}`, margin, y);
  y += 24;

  const metrics = computeMetrics(userId);

  // cards de resumo (3 colunas)
  const cardW = (pageW - margin * 2 - 20) / 3;
  const cardH = 50;
  const cards = [
    { label: 'Faturamento total', value: formatBRL(metrics.revenue) },
    { label: 'Lucro (recebido)', value: formatBRL(metrics.profit) },
    { label: 'Unidades vendidas', value: String(metrics.unitsSold) },
  ];
  cards.forEach((c, i) => {
    const x = margin + i * (cardW + 10);
    doc.setDrawColor(225, 230, 227);
    doc.setFillColor(247, 250, 248);
    doc.roundedRect(x, y, cardW, cardH, 6, 6, 'FD');
    doc.setFontSize(8);
    doc.setTextColor(...gray);
    doc.text(c.label, x + 10, y + 18);
    doc.setFontSize(13);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...dark);
    doc.text(c.value, x + 10, y + 36);
    doc.setFont('helvetica', 'normal');
  });
  y += cardH + 28;

  // gráfico de colunas (vetor, redesenhado a partir dos buckets)
  if (chartBuckets && chartBuckets.length > 0) {
    doc.setFontSize(11);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...dark);
    doc.text('Evolução do faturamento', margin, y);
    y += 10;

    const chartH = 130;
    const chartW = pageW - margin * 2;
    const chartTop = y + 10;
    const max = Math.max(1, ...chartBuckets.map(b => b.total));
    const gap = chartBuckets.length > 20 ? 2 : chartBuckets.length > 10 ? 4 : 8;
    const barW = Math.max(2, (chartW / chartBuckets.length) - gap);
    const stepX = chartW / chartBuckets.length;

    // linhas de grade
    doc.setDrawColor(230, 234, 231);
    for (let i = 0; i <= 3; i++) {
      const gy = chartTop + (chartH / 3) * i;
      doc.line(margin, gy, margin + chartW, gy);
    }

    chartBuckets.forEach((b, i) => {
      const barH = max > 0 ? (b.total / max) * chartH : 0;
      const x = margin + i * stepX + (stepX - barW) / 2;
      const by = chartTop + chartH - barH;
      doc.setFillColor(...emerald);
      if (barH > 0) doc.rect(x, by, barW, Math.max(barH, 2), 'F');
    });

    // labels do eixo X (poucos, pra não poluir)
    doc.setFontSize(7);
    doc.setTextColor(...gray);
    const labelEvery = chartBuckets.length <= 7 ? 1 : chartBuckets.length <= 14 ? 2 : 5;
    chartBuckets.forEach((b, i) => {
      if (i % labelEvery === 0 || i === chartBuckets.length - 1) {
        const x = margin + i * stepX + stepX / 2;
        doc.text(b.label, x, chartTop + chartH + 12, { align: 'center' });
      }
    });

    y = chartTop + chartH + 30;
  }

  // tabela de vendas
  const sales = getSales(userId).slice().reverse();
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...dark);
  doc.text('Histórico de vendas', margin, y);
  y += 14;

  const colWidths = [150, 90, 90, 70, 70];
  const colLabels = ['Item', 'Venda', 'Recebimento', 'Valor', 'Lucro'];
  const rowH = 16;

  function drawTableHeader(yy) {
    doc.setFillColor(240, 244, 241);
    doc.rect(margin, yy - 11, pageW - margin * 2, rowH, 'F');
    doc.setFontSize(8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(...gray);
    let x = margin + 6;
    colLabels.forEach((label, i) => {
      doc.text(label, x, yy);
      x += colWidths[i];
    });
    return yy + rowH;
  }

  y = drawTableHeader(y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);

  const pageH = doc.internal.pageSize.getHeight();
  sales.forEach(s => {
    if (y > pageH - 50) {
      doc.addPage();
      y = 50;
      y = drawTableHeader(y);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
    }
    let x = margin + 6;
    doc.setTextColor(...dark);
    const itemName = s.itemName.length > 22 ? s.itemName.slice(0, 21) + '…' : s.itemName;
    doc.text(itemName, x, y); x += colWidths[0];
    doc.setTextColor(...gray);
    doc.text(formatDate(s.date), x, y); x += colWidths[1];
    doc.text(formatDate(s.receiveDate || s.date), x, y); x += colWidths[2];
    doc.setTextColor(...emerald);
    doc.text(formatBRL(s.price), x, y); x += colWidths[3];
    doc.setTextColor(...dark);
    doc.text(formatBRL(s.price - s.cost), x, y);
    y += rowH;
  });

  if (sales.length === 0) {
    doc.setTextColor(...gray);
    doc.text('Nenhuma venda registrada ainda.', margin + 6, y);
  }

  const dateTag = new Date().toISOString().slice(0, 10);
  doc.save(`relatorio-faturamento-${dateTag}.pdf`);
  return true;
}

/* ---------------------------------------------------------
   métricas derivadas — regime de caixa: o faturamento é
   contado na data em que o dinheiro efetivamente cai
   (receiveDate), não na data em que a venda foi feita (date).
   Vendas antigas sem receiveDate usam date como fallback.
   --------------------------------------------------------- */
function getReceiveDate(sale) {
  return new Date(sale.receiveDate || sale.date);
}

function computeMetrics(userId) {
  const sales = getSales(userId);
  const items = getItems(userId);
  const now = new Date();

  // "revenue": soma de tudo que já foi vendido (inclui valores ainda a receber)
  const revenue = sales.reduce((sum, s) => sum + s.price, 0);
  const cost = sales.reduce((sum, s) => sum + s.cost, 0);

  // "revenueReceived": regime de caixa — só o que já caiu de fato
  const receivedSales = sales.filter(s => getReceiveDate(s) <= now);
  const revenueReceived = receivedSales.reduce((sum, s) => sum + s.price, 0);
  const costReceived = receivedSales.reduce((sum, s) => sum + s.cost, 0);
  const profit = revenueReceived - costReceived;

  const unitsSold = sales.length;

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  // "recebido hoje" = caiu hoje (não inclui valores agendados para o futuro)
  const salesToday = sales.filter(s => {
    const rd = getReceiveDate(s);
    return rd >= today && rd < tomorrow;
  });
  const revenueToday = salesToday.reduce((sum, s) => sum + s.price, 0);

  const monthStart = new Date();
  monthStart.setDate(1);
  monthStart.setHours(0, 0, 0, 0);
  const nextMonthStart = new Date(monthStart);
  nextMonthStart.setMonth(nextMonthStart.getMonth() + 1);
  const salesThisMonth = sales.filter(s => {
    const rd = getReceiveDate(s);
    return rd >= monthStart && rd < nextMonthStart;
  });
  const revenueThisMonth = salesThisMonth.reduce((sum, s) => sum + s.price, 0);

  // valor já vendido mas que ainda vai cair (recebimento futuro)
  const pending = sales.filter(s => getReceiveDate(s) > now);
  const pendingValue = pending.reduce((sum, s) => sum + s.price, 0);

  return {
    revenue, cost, profit, unitsSold,
    revenueReceived, costReceived,
    revenueToday, unitsToday: salesToday.length,
    revenueThisMonth,
    pendingValue, pendingCount: pending.length,
    itemCount: items.length,
    topItem: [...items].sort((a, b) => (b.sold || 0) - (a.sold || 0))[0] || null,
  };
}

/* agrupa faturamento dos últimos N dias para o gráfico,
   usando a data de recebimento (regime de caixa) */
function revenueByDay(userId, days = 14) {
  const sales = getSales(userId);
  const buckets = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - i);
    buckets.push({ date: d, total: 0, label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) });
  }
  sales.forEach(s => {
    const sd = getReceiveDate(s);
    sd.setHours(0, 0, 0, 0);
    const bucket = buckets.find(b => b.date.getTime() === sd.getTime());
    if (bucket) bucket.total += s.price;
  });
  return buckets;
}

/* ---------------------------------------------------------
   previsão de fluxo de caixa — próximos N dias
   Soma os valores já vendidos (incluindo parcelas) cuja
   receiveDate cai dentro da janela, dia por dia.
   --------------------------------------------------------- */
function getCashFlowForecast(userId, days = 30) {
  const sales = getSales(userId);
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const buckets = [];
  for (let i = 0; i < days; i++) {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    buckets.push({
      date: d,
      total: 0,
      count: 0,
      label: d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }),
      weekday: d.toLocaleDateString('pt-BR', { weekday: 'short' }),
    });
  }
  sales.forEach(s => {
    const rd = getReceiveDate(s);
    rd.setHours(0, 0, 0, 0);
    const bucket = buckets.find(b => b.date.getTime() === rd.getTime());
    if (bucket) {
      bucket.total += s.price;
      bucket.count += 1;
    }
  });

  const totalForecast = buckets.reduce((sum, b) => sum + b.total, 0);
  const next7 = buckets.slice(0, 7).reduce((sum, b) => sum + b.total, 0);
  const busiestDay = [...buckets].sort((a, b) => b.total - a.total)[0];

  return { buckets, totalForecast, next7, busiestDay };
}

/* ---------------------------------------------------------
   ranking de produtos — por lucro total e por unidades vendidas
   Revela quando o item mais vendido não é o mais lucrativo.
   --------------------------------------------------------- */
function getProductRanking(userId) {
  const items = getItems(userId);
  const sales = getSales(userId);

  const withStats = items.map(item => {
    const itemSales = sales.filter(s => s.itemId === item.id);
    const totalRevenue = itemSales.reduce((sum, s) => sum + s.price, 0);
    const totalProfit = itemSales.reduce((sum, s) => sum + (s.price - s.cost), 0);
    const unitsSold = item.sold || 0;
    const marginPct = item.price > 0 ? ((item.price - item.cost) / item.price) * 100 : 0;
    return { ...item, totalRevenue, totalProfit, unitsSold, marginPct };
  });

  const byProfit = [...withStats].sort((a, b) => b.totalProfit - a.totalProfit);
  const byUnits = [...withStats].sort((a, b) => b.unitsSold - a.unitsSold);

  // detecta se o mais vendido é diferente do mais lucrativo (insight de destaque)
  const topByUnits = byUnits[0];
  const topByProfit = byProfit[0];
  const mismatch = topByUnits && topByProfit && topByUnits.id !== topByProfit.id
    && topByUnits.unitsSold > 0 && topByProfit.totalProfit > 0;

  return { byProfit, byUnits, mismatch, topByUnits, topByProfit };
}

/* ---------------------------------------------------------
   helpers de formatação
   --------------------------------------------------------- */
function formatBRL(value) {
  return (value || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function formatDate(iso) {
  return new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function formatDateTime(iso) {
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function initials(name) {
  if (!name) return '?';
  const parts = name.trim().split(' ').filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/* ---------------------------------------------------------
   toasts
   --------------------------------------------------------- */
function showToast(message, type = 'success') {
  let wrap = document.querySelector('.toast-wrap');
  if (!wrap) {
    wrap = document.createElement('div');
    wrap.className = 'toast-wrap';
    document.body.appendChild(wrap);
  }
  const toast = document.createElement('div');
  toast.className = 'toast' + (type === 'error' ? ' error' : '');
  toast.textContent = message;
  wrap.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 0.3s';
    setTimeout(() => toast.remove(), 300);
  }, 2600);
}

/* ---------------------------------------------------------
   guarda de rota: chamada no topo de toda página interna
   --------------------------------------------------------- */
function requireAuth() {
  const user = getCurrentUser();
  if (!user) {
    window.location.href = 'index.html';
    return null;
  }
  return user;
}

/* ---------------------------------------------------------
   monta a sidebar e topbar — chamada por toda página interna
   activePage: 'inicio' | 'faturamento' | 'itens'
   --------------------------------------------------------- */
async function renderShell(activePage) {
  await initKontaAuth();
  const user = requireAuth();
  if (!user) return null;
  const status = getPlanStatus(user);
  /* "locked" agora só existe para ações específicas (criar item extra, etc.);
     nenhuma página fica totalmente bloqueada — o plano grátis tem acesso
     limitado, não acesso zero. */
  const locked = false;

  // gera automaticamente as cobranças de assinaturas mensais que já
  // venceram desde o último acesso, mantendo o histórico sempre em dia
  generateDueSubscriptionCharges(user.id);
  generateDueFixedExpenses(user.id);

  const navItem = (page, href, label, iconSvg) => {
    const isActive = activePage === page;
    return `
      <a href="${href}" class="nav-link ${isActive ? 'active' : ''}">
        ${iconSvg}
        <span>${label}</span>
      </a>`;
  };

  const metrics = computeMetrics(user.id);
  const currentTheme = getTheme();

  const themeOptionsHtml = THEMES.map(t => `
    <button class="theme-option ${currentTheme === t.id ? 'active' : ''}" onclick="selectTheme('${t.id}')">
      <span class="swatch" style="background:linear-gradient(135deg, ${t.colors[0]}, ${t.colors[1]});"></span>
      <span>${t.name}</span>
      <span class="check">${currentTheme === t.id ? icon('check') : ''}</span>
    </button>
  `).join('');

  const shellHtml = `
    <div class="sidebar-backdrop" id="sidebarBackdrop"></div>
    <aside class="sidebar" id="sidebar">
      <div class="brand">
        <div class="brand-mark"><img src="assets/logo.png" alt="Konta"></div>
        <div class="brand-name">Konta<small>Gestão financeira</small></div>
      </div>
      <div class="sidebar-revenue" id="sidebarRevenue">
        <span class="sidebar-revenue-label">Faturamento total</span>
        <span class="sidebar-revenue-value money" id="sidebarRevenueValue">${formatBRL(metrics.revenue)}</span>
        ${metrics.pendingValue > 0 ? `<span class="sidebar-revenue-pending" id="sidebarRevenuePending">${formatBRL(metrics.pendingValue)} a receber</span>` : `<span class="sidebar-revenue-pending" id="sidebarRevenuePending" style="display:none;"></span>`}
      </div>
      <div class="nav-group">
        <span class="nav-label">Geral</span>
        ${navItem('inicio', 'inicio.html', 'Início', icon('home'))}
        ${navItem('faturamento', 'faturamento.html', 'Faturamento', icon('chart'))}
        ${navItem('itens', 'itens.html', 'Itens', icon('box'))}
        ${navItem('despesas', 'despesas.html', 'Despesas', icon('receipt'))}
      </div>
      <div class="nav-group">
        <span class="nav-label">Inteligência</span>
        <a href="previsao.html" class="nav-link ${activePage === 'previsao' ? 'active' : ''}">
          ${icon('trending')}
          <span>Previsão</span>
          ${status.isFree ? `<span class="lock-badge">Pro</span>` : ''}
        </a>
      </div>
      <div class="sidebar-footer">
        <button class="theme-trigger" id="themeTrigger">
          <span class="swatch-stack">
            ${THEMES.map(t => `<span style="background:${t.colors[0]}"></span>`).join('')}
          </span>
          <span>Tema</span>
          ${icon('chevronRight')}
        </button>
        ${status.isPaid
          ? `<div class="plan-pill"><span class="dot"></span><span class="label">Plano</span><span class="value">Ativo</span></div>`
          : status.isTrial
          ? `<div class="plan-pill trial"><span class="dot"></span><span class="label">Teste grátis</span><span class="value">${status.daysLeft}d</span></div>`
          : `<div class="plan-pill trial" style="border-color:var(--border)"><span class="dot" style="background:var(--text-faint)"></span><span class="label">Plano</span><span class="value">Grátis</span></div>`
        }
        <div class="user-chip">
          <button class="user-avatar" id="avatarBtn" title="Trocar foto de perfil" aria-label="Trocar foto de perfil">
            ${user.avatar ? `<img src="${user.avatar}" alt="">` : initials(user.name)}
          </button>
          <input type="file" id="avatarInput" accept="image/*" style="display:none;">
          <div class="user-meta">
            <div class="user-name">${escapeHtml(user.name)}</div>
            <div class="user-role">Cliente</div>
          </div>
          <button class="logout-btn" onclick="logout()" title="Sair" aria-label="Sair">
            ${icon('logout')}
          </button>
        </div>
      </div>
    </aside>
    <div class="theme-popover" id="themePopover">
      <div class="theme-popover-title">Escolha a paleta</div>
      ${themeOptionsHtml}
    </div>
    <div class="avatar-popover" id="avatarPopover">
      <button class="avatar-popover-option" id="avatarChooseBtn">${icon('image')} Escolher foto</button>
      ${user.avatar ? `<button class="avatar-popover-option danger" id="avatarRemoveBtn">${icon('trash')} Remover foto</button>` : ''}
    </div>
    <div class="topbar">
      <button class="menu-btn" id="menuBtn" aria-label="Abrir menu">${icon('menu')}</button>
      <div class="brand" style="border:none;padding:0;margin:0;">
        <div class="brand-mark" style="width:28px;height:28px;"><img src="assets/logo.png" alt="Konta"></div>
        <div class="brand-name" style="font-size:0.95rem;">Konta</div>
      </div>
      <div class="topbar-revenue money" id="topbarRevenueValue">${formatBRL(metrics.revenue)}</div>
    </div>
  `;

  document.getElementById('shellRoot').innerHTML = shellHtml;

  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  const menuBtn = document.getElementById('menuBtn');
  if (menuBtn) {
    menuBtn.addEventListener('click', () => {
      sidebar.classList.add('open');
      backdrop.classList.add('open');
    });
  }
  if (backdrop) {
    backdrop.addEventListener('click', () => {
      sidebar.classList.remove('open');
      backdrop.classList.remove('open');
    });
  }

  // popover de tema: posiciona ao lado do botão e fecha ao clicar fora
  const themeTrigger = document.getElementById('themeTrigger');
  const themePopover = document.getElementById('themePopover');
  if (themeTrigger && themePopover) {
    themeTrigger.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = themePopover.classList.contains('open');
      if (isOpen) {
        themePopover.classList.remove('open');
        return;
      }
      const rect = themeTrigger.getBoundingClientRect();
      const popW = 220;
      let left = rect.right + 10;
      let top = Math.min(rect.top, window.innerHeight - 260);
      if (left + popW > window.innerWidth - 10) {
        left = Math.max(10, rect.left - popW - 10);
      }
      if (window.innerWidth <= 880) {
        // no mobile a sidebar ocupa a tela toda; centraliza horizontalmente
        // e abre para cima do botão se não houver espaço suficiente abaixo
        const popoverEstH = 230; // altura aproximada com 4 opções de tema
        left = Math.max(10, (window.innerWidth - popW) / 2);
        const spaceBelow = window.innerHeight - rect.bottom;
        if (spaceBelow < popoverEstH + 16) {
          top = Math.max(10, rect.top - popoverEstH - 8);
        } else {
          top = rect.bottom + 8;
        }
      }
      themePopover.style.left = left + 'px';
      themePopover.style.top = top + 'px';
      themePopover.classList.add('open');
    });
    document.addEventListener('click', (e) => {
      if (!themePopover.contains(e.target) && e.target !== themeTrigger) {
        themePopover.classList.remove('open');
      }
    });
  }

  // popover de avatar: mesmo padrão de posicionamento do popover de tema
  const avatarBtn = document.getElementById('avatarBtn');
  const avatarPopover = document.getElementById('avatarPopover');
  const avatarInput = document.getElementById('avatarInput');
  if (avatarBtn && avatarPopover) {
    avatarBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isOpen = avatarPopover.classList.contains('open');
      if (isOpen) {
        avatarPopover.classList.remove('open');
        return;
      }
      const rect = avatarBtn.getBoundingClientRect();
      const popW = 200;
      const popoverEstH = 100;
      let left = rect.right + 10;
      let top = rect.bottom - popoverEstH;
      if (left + popW > window.innerWidth - 10) {
        left = Math.max(10, rect.left - popW - 10);
      }
      if (window.innerWidth <= 880) {
        left = Math.max(10, (window.innerWidth - popW) / 2);
        const spaceBelow = window.innerHeight - rect.bottom;
        top = spaceBelow < popoverEstH + 16 ? Math.max(10, rect.top - popoverEstH - 8) : rect.bottom + 8;
      }
      avatarPopover.style.left = left + 'px';
      avatarPopover.style.top = top + 'px';
      avatarPopover.classList.add('open');
    });
    document.addEventListener('click', (e) => {
      if (!avatarPopover.contains(e.target) && e.target !== avatarBtn) {
        avatarPopover.classList.remove('open');
      }
    });

    const chooseBtn = document.getElementById('avatarChooseBtn');
    if (chooseBtn) {
      chooseBtn.addEventListener('click', () => {
        avatarPopover.classList.remove('open');
        avatarInput.click();
      });
    }

    avatarInput.addEventListener('change', async () => {
      const file = avatarInput.files && avatarInput.files[0];
      avatarInput.value = ''; // permite escolher o mesmo arquivo de novo depois
      if (!file) return;
      try {
        const dataUrl = await readAndResizeImage(file);
        await setUserAvatar(user.id, dataUrl);
        showToast('Foto de perfil atualizada.');
        await renderShell(activePage); // re-renderiza a sidebar com a nova foto
      } catch (err) {
        showToast(err.message || 'Não foi possível atualizar a foto.', 'error');
      }
    });

    const removeBtn = document.getElementById('avatarRemoveBtn');
    if (removeBtn) {
      removeBtn.addEventListener('click', async () => {
        avatarPopover.classList.remove('open');
        await removeUserAvatar(user.id);
        showToast('Foto de perfil removida.', 'error');
        await renderShell(activePage);
      });
    }
  }

  return { user, status, locked };
}

/* troca o tema e re-renderiza o shell para refletir a seleção ativa */
function selectTheme(themeId) {
  applyTheme(themeId);
  const popover = document.getElementById('themePopover');
  if (popover) popover.classList.remove('open');
  if (typeof onThemeChange === 'function') onThemeChange();
}

/* atualiza o valor de faturamento exibido na sidebar/topbar sem recarregar a página */
/* ---------------------------------------------------------
   confete: celebração visual leve para momentos de conquista
   (ex: meta de faturamento batida). Sem dependências externas.
   --------------------------------------------------------- */
function launchConfetti(anchorEl) {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

  const colors = ['#34C77B', '#D9A441', '#3DA8F5', '#A875F5', '#F0973D'];
  const rect = anchorEl ? anchorEl.getBoundingClientRect() : { left: window.innerWidth / 2, top: window.innerHeight / 3, width: 0 };
  const originX = rect.left + rect.width / 2;
  const originY = rect.top;

  const container = document.createElement('div');
  container.className = 'confetti-container';
  document.body.appendChild(container);

  const pieceCount = 36;
  for (let i = 0; i < pieceCount; i++) {
    const piece = document.createElement('span');
    piece.className = 'confetti-piece';
    const angle = (Math.random() - 0.5) * Math.PI * 1.3 - Math.PI / 2; // leque pra cima
    const distance = 120 + Math.random() * 180;
    const dx = Math.cos(angle) * distance;
    const dy = Math.sin(angle) * distance - 60;
    const rotation = Math.random() * 720 - 360;
    const size = 6 + Math.random() * 6;
    const color = colors[i % colors.length];
    const delay = Math.random() * 0.15;

    piece.style.left = originX + 'px';
    piece.style.top = originY + 'px';
    piece.style.width = size + 'px';
    piece.style.height = size * 0.4 + 'px';
    piece.style.background = color;
    piece.style.setProperty('--dx', dx + 'px');
    piece.style.setProperty('--dy', dy + 'px');
    piece.style.setProperty('--rot', rotation + 'deg');
    piece.style.animationDelay = delay + 's';
    container.appendChild(piece);
  }

  setTimeout(() => container.remove(), 1700);
}
function animateNumber(el, fromValue, toValue, opts = {}) {
  if (!el) return;
  const duration = opts.duration || 600;
  const format = opts.format || formatBRL;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = format(toValue);
    return;
  }
  const start = performance.now();
  function tick(now) {
    const elapsed = now - start;
    const progress = Math.min(1, elapsed / duration);
    // easeOutCubic: começa rápido e desacelera no final, parece "chegar" no valor
    const eased = 1 - Math.pow(1 - progress, 3);
    const current = fromValue + (toValue - fromValue) * eased;
    el.textContent = format(current);
    if (progress < 1) {
      requestAnimationFrame(tick);
    } else {
      el.textContent = format(toValue);
    }
  }
  requestAnimationFrame(tick);
}

function refreshSidebarRevenue(userId) {
  const metrics = computeMetrics(userId);
  const sidebarEl = document.getElementById('sidebarRevenueValue');
  const topbarEl = document.getElementById('topbarRevenueValue');
  const pendingEl = document.getElementById('sidebarRevenuePending');
  if (sidebarEl) {
    const previous = parseBRL(sidebarEl.textContent);
    animateNumber(sidebarEl, previous, metrics.revenue);
    sidebarEl.classList.remove('bump');
    requestAnimationFrame(() => {
      sidebarEl.classList.add('bump');
      setTimeout(() => sidebarEl.classList.remove('bump'), 260);
    });
  }
  if (topbarEl) topbarEl.textContent = formatBRL(metrics.revenue);
  if (pendingEl) {
    if (metrics.pendingValue > 0) {
      pendingEl.textContent = `${formatBRL(metrics.pendingValue)} a receber`;
      pendingEl.style.display = 'block';
    } else {
      pendingEl.style.display = 'none';
    }
  }
}

/* lê de volta um valor formatado em BRL para número (inverso de formatBRL,
   usado para saber de onde a animação de contagem deve partir) */
function parseBRL(text) {
  if (!text) return 0;
  const cleaned = text.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  const value = parseFloat(cleaned);
  return isNaN(value) ? 0 : value;
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

/* conjunto pequeno de ícones inline (sem dependência externa) */
function icon(name) {
  const icons = {
    home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11.5 12 4l9 7.5"/><path d="M5 10v9.5a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V10"/></svg>',
    chart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="M7 16v-4M12 16V8M17 16v-7"/></svg>',
    box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
    logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/></svg>',
    menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>',
    lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
    plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6"/></svg>',
    edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>',
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>',
    cart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"/><circle cx="19" cy="21" r="1"/><path d="M2.5 2.5h2l2.6 13.4a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H5.2"/></svg>',
    box2: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="13" rx="1"/><path d="M3 8 12 3l9 5M9 13h6"/></svg>',
    crown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 18h18M4 18l-1-9 5 4 4-7 4 7 5-4-1 9"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    chevronRight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>',
    receipt: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2h12v20l-3-2-3 2-3-2-3 2Z"/><path d="M9 7h6M9 11h6M9 15h3"/></svg>',
    download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/></svg>',
    target: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/></svg>',
    alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10.3 3.9 1.8 18a1.8 1.8 0 0 0 1.5 2.7h17.4a1.8 1.8 0 0 0 1.5-2.7L13.7 3.9a1.8 1.8 0 0 0-3.4 0Z"/><path d="M12 9v4M12 17h.01"/></svg>',
    calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 9h18M8 3v4M16 3v4"/></svg>',
    layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 2 7l10 5 10-5-10-5Z"/><path d="m2 17 10 5 10-5M2 12l10 5 10-5"/></svg>',
    trending: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17 9 11l4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m17 2 4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
    tag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2H2v10l9.3 9.3a2 2 0 0 0 2.84 0l7.16-7.16a2 2 0 0 0 0-2.84L12 2Z"/><circle cx="6.5" cy="6.5" r="1.5" fill="currentColor" stroke="none"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>',
    medal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="15" r="6"/><path d="M9 10 6 2h3l3 6 3-6h3l-3 8"/></svg>',
  };
  return icons[name] || '';
}

/* ---------------------------------------------------------
   modal de upgrade (chamado quando recurso bloqueado)
   --------------------------------------------------------- */
function ensureUpgradeModal() {
  if (document.getElementById('upgradeModal')) return;
  const hasRealCheckout = CAKTO_CHECKOUT_URL && CAKTO_CHECKOUT_URL.trim().length > 0;
  const div = document.createElement('div');
  div.innerHTML = `
    <div class="modal-backdrop" id="upgradeModal">
      <div class="modal">
        <div class="modal-head">
          <h3>Desbloqueie o plano completo</h3>
          <button class="modal-close" onclick="hideUpgradeModal()">${icon('close')}</button>
        </div>
        <p style="margin-bottom:18px;">Seu período de teste gratuito terminou. Assine para continuar lançando vendas, cadastrando itens ilimitados e acompanhando seu faturamento.</p>
        <div class="card" style="background:var(--surface-2);margin-bottom:18px;">
          <div style="display:flex;align-items:baseline;gap:6px;margin-bottom:4px;">
            <span class="money" style="font-size:1.7rem;color:var(--emerald);">R$ 24,90</span>
            <span style="color:var(--text-faint);font-size:0.85rem;">/ mês</span>
          </div>
          <p style="font-size:0.82rem;">Itens ilimitados, relatórios completos e histórico de vendas sem limite.</p>
        </div>
        ${hasRealCheckout
          ? `<button class="btn btn-primary btn-block" onclick="goToCaktoCheckout()">${icon('cart')} Assinar com a Cakto</button>
             <p style="font-size:0.72rem;color:var(--text-faint);margin-top:8px;text-align:center;">Pagamento processado pela Cakto. Você será redirecionado.</p>`
          : `<button class="btn btn-primary btn-block" onclick="simulateUpgrade()">Assinar agora (simulação)</button>`
        }
        <button class="btn btn-ghost btn-block" style="margin-top:10px;" onclick="hideUpgradeModal()">Continuar no modo limitado</button>
      </div>
    </div>
  `;
  document.body.appendChild(div);
}

function showUpgradeModal() {
  ensureUpgradeModal();
  document.getElementById('upgradeModal').classList.add('open');
}
function hideUpgradeModal() {
  const m = document.getElementById('upgradeModal');
  if (m) m.classList.remove('open');
}
async function simulateUpgrade() {
  const user = getCurrentUser();
  if (!user) return;
  await upgradeToPaid(user.id);
  hideUpgradeModal();
  showToast('Pagamento simulado com sucesso. Plano ativado!');
  setTimeout(() => window.location.reload(), 900);
}

/* abre o checkout real da Cakto numa nova aba. A liberação automática
   do plano pago, quando o pagamento for aprovado, depende do Webhook
   da Cakto estar configurado com um backend (ver README.md). */
function goToCaktoCheckout() {
  if (!CAKTO_CHECKOUT_URL) return;
  window.open(CAKTO_CHECKOUT_URL, '_blank', 'noopener');
  hideUpgradeModal();
  showToast('Você foi redirecionado para o pagamento. Após confirmar, seu acesso será liberado.');
}
