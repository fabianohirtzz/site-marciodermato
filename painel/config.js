// Configuração pública do painel do Dr. Márcio. A anon key é segura por design
// (RLS no banco). Projeto Supabase COMPARTILHADO com o HD360 — por isso os nomes
// prefixados com mt_ / marcio- para isolar.
export const SUPABASE_URL = 'https://euzmbswywwhmicjlszqw.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV1em1ic3d5d3dobWljamxzenF3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA0NDEyODYsImV4cCI6MjA5NjAxNzI4Nn0.oSIv6fSKVxO9Umuii6xt98cT0yoSqepTIzVCdcocfuU';

export const POSTS_TABLE = 'mt_posts';
export const SITE_META_TABLE = 'mt_site_meta';
export const STORAGE_BUCKET = 'marcio-blog-images';
// Slug REAL da Edge Function no Supabase (o Dashboard gerou 'clever-endpoint'
// ao criar; o nome de exibição é 'publish-marcio', mas a URL usa o slug).
export const PUBLISH_FN = 'clever-endpoint';

// Cor padrão sugerida ao criar uma categoria nova (teal da marca).
export const DEFAULT_CATEGORY_COLOR = '#057f7f';

// Funil de leads e métricas (acesso só pela allowlist mt_painel_usuarios).
export const LEADS_TABLE = 'mt_leads';
export const EVENTOS_TABLE = 'mt_lead_eventos';
export const INVEST_TABLE = 'mt_investimento';
export const METRICAS_TABLE = 'mt_metricas';
export const USUARIOS_TABLE = 'mt_painel_usuarios';
