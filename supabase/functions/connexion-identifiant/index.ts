import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ code:'methode' },405);
  let b: { identifier?:string; password?:string };
  try { b=await req.json(); } catch { return reply({ code:'connexion_impossible' },400); }
  const identifier=String(b.identifier??'').trim().toLowerCase();
  const password=String(b.password??'');
  if (!/^[a-z0-9.]{4,40}$/.test(identifier) || password.length<8) return reply({ code:'identifiants_invalides' },401);

  const url=Deno.env.get('SUPABASE_URL')!;
  const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const anon=Deno.env.get('SUPABASE_ANON_KEY')!;
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
  const auth=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:profile}=await admin.from('profiles').select('id').ilike('login_handle',identifier).maybeSingle();
  if(!profile) return reply({code:'identifiants_invalides'},401);
  const {data:userData}=await admin.auth.admin.getUserById(profile.id);
  const email=userData.user?.email;
  if(!email) return reply({code:'identifiants_invalides'},401);
  const {data,error}=await auth.auth.signInWithPassword({email,password});
  if(error || !data.session) return reply({code:'identifiants_invalides'},401);
  return reply({access_token:data.session.access_token,refresh_token:data.session.refresh_token,expires_in:data.session.expires_in,token_type:data.session.token_type});
});
