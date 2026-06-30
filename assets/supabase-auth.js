/* ===========================================================
   KONTA — autenticação via Supabase (substitui o login "caseiro"
   que antes vivia inteiramente em localStorage).

   IMPORTANTE — o que este arquivo faz e o que ainda NÃO faz:
   - Login, cadastro e confirmação por e-mail agora são reais,
     via Supabase Auth. A senha nunca mais fica visível no código
     nem gravada em texto puro em lugar nenhum.
   - Itens, vendas, despesas etc. AINDA estão em localStorage —
     essa é só a primeira etapa da migração. Nada relacionado a
     dados de negócio muda neste momento.

   Estratégia de compatibilidade:
   - getCurrentUser() continua sendo chamada de forma síncrona em
     várias partes do app já existente (renderShell, requireAuth).
     Para não precisar reescrever todas as páginas agora, mantemos
     um pequeno "cache" da sessão atual em memória (kontaAuthCache),
     populado de forma assíncrona uma vez por carregamento de
     página, logo no topo do <script>. getCurrentUser() lê esse
     cache de forma síncrona depois disso.
   =========================================================== */

const SUPABASE_URL = 'https://yucivmuncnwjruxfdmyd.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_DEl1CRxWEAwpiQe0c5Cwiw_70GBQzc1';

const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);

/* cache em memória da sessão atual — populado por initKontaAuth() */
let kontaAuthCache = {
  ready: false,    // true depois que initKontaAuth() termina pelo menos uma vez
  user: null,       // { id, name, email, plan, trialStart, avatar, theme, createdAt } | null
};

/* ---------------------------------------------------------
   inicialização — toda página (login e páginas internas) deve
   chamar `await initKontaAuth()` antes de usar getCurrentUser().
   Verifica se há uma sessão Supabase ativa e, se houver, busca o
   perfil correspondente na tabela `profiles`.
   --------------------------------------------------------- */
async function initKontaAuth() {
  try {
    const { data: { session }, error } = await supabaseClient.auth.getSession();
    if (error || !session) {
      kontaAuthCache = { ready: true, user: null };
      return null;
    }
    const profile = await fetchKontaProfile(session.user.id, session.user.email);
    kontaAuthCache = { ready: true, user: profile };
    return profile;
  } catch (err) {
    console.error('initKontaAuth falhou:', err);
    kontaAuthCache = { ready: true, user: null };
    return null;
  }
}

/* busca o perfil (tabela profiles) de um usuário autenticado.
   Combina o e-mail (que vive em auth.users, não em profiles)
   com os demais dados de perfil. */
async function fetchKontaProfile(userId, email) {
  const { data, error } = await supabaseClient
    .from('profiles')
    .select('*')
    .eq('id', userId)
    .single();

  if (error || !data) {
    console.error('Não foi possível carregar o perfil:', error);
    return null;
  }

  return {
    id: data.id,
    email: email,
    name: data.name,
    plan: data.plan,
    trialStart: data.trial_start,
    avatar: data.avatar_url || null,
    theme: data.theme,
    createdAt: data.created_at,
  };
}

/* versão síncrona, igual a função antiga — só funciona depois
   que initKontaAuth() já rodou pelo menos uma vez na página. */
function getCurrentUser() {
  return kontaAuthCache.user;
}

/* ---------------------------------------------------------
   cadastro (signup)
   --------------------------------------------------------- */
async function signup(name, email, pass) {
  const trimmedName = name.trim();
  const trimmedEmail = email.trim();

  if (!trimmedName || !trimmedEmail || pass.length < 6) {
    return { ok: false, error: 'Preencha nome, e-mail e uma senha com 6+ caracteres.' };
  }

  const redirectUrl = window.location.origin + window.location.pathname.replace(/index\.html$/, '') + 'inicio.html';

  const { data, error } = await supabaseClient.auth.signUp({
    email: trimmedEmail,
    password: pass,
    options: {
      emailRedirectTo: redirectUrl,
    },
  });

  if (error) {
    // mensagens mais comuns, traduzidas para o usuário final
    if (error.message && error.message.toLowerCase().includes('already registered')) {
      return { ok: false, error: 'Já existe uma conta com esse e-mail.' };
    }
    if (error.message && error.message.toLowerCase().includes('password')) {
      return { ok: false, error: 'Senha muito curta ou fraca. Use 6 ou mais caracteres.' };
    }
    return { ok: false, error: 'Não foi possível criar a conta. Tente novamente.' };
  }

  if (!data.user) {
    return { ok: false, error: 'Não foi possível criar a conta. Tente novamente.' };
  }

  // cria a linha correspondente na tabela profiles
  const { error: profileError } = await supabaseClient.from('profiles').insert({
    id: data.user.id,
    name: trimmedName,
    plan: 'trial',
  });

  if (profileError) {
    console.error('Erro ao criar perfil:', profileError);
    // a conta de autenticação já foi criada; mesmo assim avisamos
    // o usuário para tentar de novo (perfil pode ser recriado no login)
    return { ok: false, error: 'Conta criada, mas houve um problema ao salvar seus dados. Tente entrar novamente em alguns instantes.' };
  }

  // com confirmação de e-mail ativada, não há sessão ainda —
  // a pessoa precisa clicar no link recebido por e-mail primeiro.
  const needsEmailConfirmation = !data.session;

  return { ok: true, needsEmailConfirmation, email: trimmedEmail };
}

/* ---------------------------------------------------------
   login
   --------------------------------------------------------- */
async function login(email, pass) {
  const { data, error } = await supabaseClient.auth.signInWithPassword({
    email: email.trim(),
    password: pass,
  });

  if (error) {
    if (error.message && error.message.toLowerCase().includes('email not confirmed')) {
      return { ok: false, error: 'Confirme seu e-mail antes de entrar. Verifique sua caixa de entrada.' };
    }
    return { ok: false, error: 'E-mail ou senha incorretos.' };
  }

  const profile = await fetchKontaProfile(data.user.id, data.user.email);
  if (!profile) {
    return { ok: false, error: 'Não foi possível carregar sua conta. Tente novamente.' };
  }

  kontaAuthCache = { ready: true, user: profile };
  return { ok: true, user: profile };
}

/* ---------------------------------------------------------
   logout
   --------------------------------------------------------- */
async function logout() {
  await supabaseClient.auth.signOut();
  kontaAuthCache = { ready: true, user: null };
  window.location.href = 'index.html';
}
