// rescore — Supabase Edge Function(Deno). 한 사람의 기록 전체를 game.js로 다시 계산해 sets.xp·profiles를 쓴다.
//
// 설계: docs/superpowers/plans/2026-12-23-phase1-rule-v2-ui.md Task 6·Task 0 결과,
//       SQL supabase/migrations/2026-12-23-rule-v2.sql(표·함수), 2026-12-23-rescore-hooks.sql(호출 트리거·매일 재계산).
// - 규칙은 여기 없다. 점수·호봉·휘장·계급은 game.js(화면과 같은 파일), 계산 순서·쓰기 계획은 compute.js.
//   이 파일은 DB를 읽고 쓰는 일만 한다.
// - 연결: SUPABASE_DB_URL(postgres 역할) + npm:postgres. SQL 트리거는 current_user가 authenticated·anon이 아니면
//   규칙 검사를 건너뛰므로(닫힌 주 세트의 xp도 다시 쓸 수 있다), 이 연결로만 xp를 쓴다.
// - 사람마다 계산 트랜잭션 하나: rescore_lock(uid)로 같은 사람 동시 계산을 줄 세운 뒤 읽기 → 계산 → 바뀐 것만 쓰기.
// - 보급: 계산 트랜잭션 안에서는 이미 뽑힌 값만 supply_days로 한 번에 읽는다. 아직 안 뽑힌 지난 평일이 있으면
//   아무것도 쓰지 않고 나와서, 따로 짧은 트랜잭션에서 supply_of로 뽑은 뒤 계산을 한 번 더 한다(그래도 남으면 오류).
//   supply_of는 전역 잠금(7101)을 트랜잭션 끝까지 쥐므로, 사람 계산 트랜잭션 안에서 부르지 않는다.
//   오늘(KST) 뒤의 날(자정 직전 「내일」 세트)은 supply_of가 거부하므로 뽑지 않고 보급 미정으로 계산한다(다음 호출에서 채워짐).
// - 무한 반복 방지(두 겹):
//   ① 바뀐 값이 없으면 아무것도 쓰지 않는다(writePlan + SQL의 `xp is distinct from`).
//   ② 우리가 xp를 고친 sets 갱신은 호출 트리거가 「xp만 바뀐 행」으로 보고 부르지 않는다(rescore-hooks.sql).
//      대시보드 웹훅 형식으로 와도 parseRequest가 xp만 바뀐 갱신을 건너뛴다.
// - 비밀값(RESCORE_SECRET)·DB 주소는 응답·로그에 찍지 않는다(safeMessage로 가림).
import postgres from 'npm:postgres@3.4.5';
// game.js·compute.js는 UMD라 ESM으로 읽히면 globalThis.PU·globalThis.PURescore를 만든다.
// 런타임이 CommonJS로 읽으면(module.exports) 전역 대신 default로 온다 — 두 경우 모두 받는다.
// 정적 import로 둔다 — 배포 번들러가 파일을 확실히 함께 싣도록(동적 import('./game.js')와 결과는 같다).
import * as gameMod from './game.js';
import * as computeMod from './compute.js';

// 배포 날짜. 대시보드에 붙여 넣을 때 그날로 고친다(README 「배포」). 응답의 build로 나간다.
const BUILD = '2026-12-23';

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
// deno-lint-ignore no-explicit-any
const PU = G.PU ?? (gameMod as any).default;
// deno-lint-ignore no-explicit-any
const RC = G.PURescore ?? (computeMod as any).default;
if (!PU || typeof PU.scoreHistory !== 'function' || !RC || typeof RC.compute !== 'function') {
  throw new Error('rescore: game.js·compute.js를 읽지 못했습니다(함수 폴더에 세 파일이 다 있는지 확인)');
}
// 응답에 붙이는 판 표시: 규칙 판, 배포 날짜, game.js 지문(저장소에서 `npm run fingerprint`로 낸 값과 같아야 한다)
const VERSION = { rule: String(PU.RULE_V2 && PU.RULE_V2.version), build: BUILD, game: String(RC.fingerprint(PU)) };

type Sql = postgres.Sql;
type Tx = postgres.TransactionSql;

interface SetRow { id: string; at: string; mode: string; n: number; up: number | null; down: number | null;
  challenge: boolean; challenge_ok: boolean; target: number | null; xp: number | null }
interface ProfileRow { hobong: number | null; badge: string | null; rank_label: string | null; unlocked: number | null; pb_at: Date | string | null }
interface Outcome { sets: number; profile: boolean; complete: boolean }
interface NeedDraw { draw: string[] }

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

// 이미 뽑힌 보급 값을 한 번에 읽는다(뽑지 않음). days 중 표에 있는 것만 돌려준다.
async function readDrawn(tx: Tx, days: string[]): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (!days.length) return out;
  const want = new Set(days), from = days.reduce((a, b) => (a < b ? a : b));
  const rows = await tx<{ day: string; value: number | string }[]>`
    select d.day::text as day, d.value from public.supply_days(${from}::date) d`;
  for (const r of rows) {
    const v = Number(r.value); // int지만 드라이버가 문자열로 줘도 받는다
    if (want.has(r.day) && Number.isFinite(v)) out[r.day] = v;
  }
  return out;
}

// 아직 안 뽑힌 평일의 보급을 뽑는다 — 사람 계산과 분리된 짧은 트랜잭션(전역 잠금 7101을 이 안에서만 쥔다)
async function drawSupply(sql: Sql, days: string[]): Promise<void> {
  await sql.begin(async (tx: Tx) => {
    for (const d of [...days].sort()) await tx`select public.supply_of(${d}::date) as v`;
  });
}

// 한 번의 계산 트랜잭션. 안 뽑힌 지난 평일이 있으면 아무것도 쓰지 않고 { draw } 를 돌려준다.
async function attempt(tx: Tx, uid: string): Promise<Outcome | NeedDraw> {
  await tx`select public.rescore_lock(${uid}::uuid)`;
  // 시각은 UTC ISO 문자열(ms)로 받는다 — 드라이버의 날짜 해석에 기대지 않는다. date 열도 모두 text로.
  const sets = await tx<SetRow[]>`
    select s.id::text as id, to_char(s.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at,
           s.mode, s.n, s.up::float8 as up, s.down::float8 as down, s.challenge, s.challenge_ok, s.target, s.xp
    from public.sets s where s.user_id = ${uid}::uuid order by s.at, s.id`;
  const leaves = (await tx<{ d: string }[]>`select l.start_day::text as d from public.leaves l where l.user_id = ${uid}::uuid`)
    .map((r) => r.d);
  const sick = await tx<{ start_day: string; end_day: string | null }[]>`
    select k.start_day::text as start_day, k.end_day::text as end_day from public.sick_leaves k where k.user_id = ${uid}::uuid`;
  const holidays = (await tx<{ d: string }[]>`select h.day::text as d from public.holidays h`).map((r) => r.d);
  const profRows = await tx<ProfileRow[]>`select p.hobong, p.badge, p.rank_label, p.unlocked, p.pb_at from public.profiles p where p.id = ${uid}::uuid`;
  const [{ today }] = await tx<{ today: string }[]>`select ((now() at time zone 'Asia/Seoul')::date)::text as today`;

  const base = { sets: [...sets], leaves, sick: [...sick], holidays, now: Date.now() };
  const first = RC.compute(PU, { ...base, supply: {} });
  const fetch: string[] = RC.supplyDaysToFetch(first.needSupplyDays, today);
  const supply = await readDrawn(tx, fetch);
  const missing = fetch.filter((d) => !(d in supply));
  if (missing.length) return { draw: missing }; // 쓰기 전에 나간다 — 뽑은 뒤 다시 계산

  const result = first.needSupplyDays.length ? RC.compute(PU, { ...base, supply }) : first;
  // 뽑을 수 있는 날(오늘 이하)이 아직 미정이면 계산이 어긋난 것이다 — 쓰지 않고 오류
  const left: string[] = RC.supplyDaysToFetch(result.needSupplyDays, today);
  if (left.length) throw new Error(`보급 값이 비어 있는 날: ${left.join(',')}`);

  const plan = RC.writePlan(result, sets, profRows[0] ?? null);
  let updated = 0;
  if (plan.sets.length) {
    // 한 문장으로: 바뀐 세트만, 그 사람 것만, 값이 실제로 다를 때만.
    // ::text::jsonb — 드라이버가 $1을 jsonb로 알면 문자열을 한 번 더 JSON으로 감싼다(그러면 배열이 아니라 문자열이 된다)
    const res = await tx`
      update public.sets s set xp = v.xp
      from jsonb_to_recordset(${JSON.stringify(plan.sets)}::text::jsonb) as v(id uuid, xp int)
      where s.id = v.id and s.user_id = ${uid}::uuid and s.xp is distinct from v.xp`;
    updated = res.count;
  }
  if (plan.profile) {
    const p = plan.profile as Record<string, string | number | null>;
    await tx`update public.profiles set ${tx(p, Object.keys(p))} where id = ${uid}::uuid`;
  }
  return { sets: updated, profile: !!plan.profile, complete: !!result.complete };
}

async function rescoreUser(sql: Sql, uid: string): Promise<Outcome> {
  let pending: string[] = [];
  for (let i = 0; i < 2; i++) {
    const r = await sql.begin((tx: Tx) => attempt(tx, uid)) as Outcome | NeedDraw;
    if (!('draw' in r)) return r;
    pending = r.draw;
    if (i === 0) await drawSupply(sql, pending);
  }
  throw new Error(`보급 값을 정하지 못한 날: ${pending.join(',')}`);
}

// 비밀값: 함수 환경 변수 RESCORE_SECRET이 있으면 그것, 없으면 DB Vault의 rescore_secret을 읽는다(처음 한 번, 그 뒤 기억).
// Vault 값은 SQL `vault.create_secret(encode(gen_random_bytes(32),'hex'), 'rescore_secret')`로 DB 안에서 만들어 사람이 보거나 옮겨 적지 않는다.
let vaultSecret: string | null = null;
async function loadSecret(dbUrl: string): Promise<string> {
  const env = Deno.env.get('RESCORE_SECRET') ?? '';
  if (env) return env;
  if (vaultSecret !== null) return vaultSecret;
  if (!dbUrl) return '';
  const s = postgres(dbUrl, { prepare: false, max: 1, connect_timeout: 10, idle_timeout: 5 });
  try {
    const rows = await s`select decrypted_secret as v from vault.decrypted_secrets where name = 'rescore_secret'` as unknown as { v: string }[];
    vaultSecret = rows.length ? String(rows[0].v) : '';
  } catch (_) {
    vaultSecret = null; // 다음 요청에서 다시 시도
    return '';
  } finally {
    await s.end({ timeout: 5 });
  }
  return vaultSecret;
}

Deno.serve(async (req: Request) => {
  const dbUrl = Deno.env.get('SUPABASE_DB_URL') ?? '';
  if (req.method !== 'POST') return json(405, { error: 'POST만 받습니다' });
  const secret = await loadSecret(dbUrl);
  const hide: string[] = [secret, ...RC.urlSecrets(dbUrl)];
  if (!RC.secretOk(req.headers.get('x-rescore-secret'), secret)) {
    if (!secret) console.error('rescore: RESCORE_SECRET이 설정되지 않아 모든 요청을 거부합니다');
    return json(401, { error: 'unauthorized' });
  }

  let plan: { all?: true; userIds?: string[]; skip?: string };
  try {
    let body: unknown;
    try { body = await req.json(); } catch (_) { throw new RC.BadRequest('본문이 JSON이 아닙니다'); }
    plan = RC.parseRequest(body);
  } catch (e) {
    if (e instanceof RC.BadRequest) return json(400, { error: RC.safeMessage(e, hide), ...VERSION });
    return json(500, { error: RC.safeMessage(e, hide), ...VERSION });
  }
  if (plan.skip) return json(200, { users: 0, updatedSets: 0, skipped: plan.skip, ...VERSION });
  if (!dbUrl) { console.error('rescore: SUPABASE_DB_URL 없음'); return json(500, { error: 'DB 연결 설정이 없습니다', ...VERSION }); }

  // prepare:false — 트랜잭션 풀러(6543) 호환. 요청마다 연결을 열고 끝에 닫는다.
  // 생성도 try 안에서 한다 — 접속 문자열이 잘못돼 생성자가 던져도 문구를 가린 뒤 500으로 돌려준다.
  let sql: Sql | null = null;
  try {
    sql = postgres(dbUrl, { prepare: false, max: 1, connect_timeout: 10, idle_timeout: 5 });
    // 전원: 프로필이 있는 사람 + 세트만 있는 사람(프로필 없는 사람은 sets.xp만 고친다)
    const ids: string[] = plan.all
      ? (await sql<{ id: string }[]>`select id::text as id from public.profiles union select distinct user_id::text from public.sets order by 1`)
        .map((r) => r.id)
      : plan.userIds ?? [];
    let updatedSets = 0, updatedProfiles = 0, incomplete = 0;
    const errors: { user_id: string; error: string }[] = [];
    for (const uid of ids) {
      try {
        const r = await rescoreUser(sql, uid);
        updatedSets += r.sets; if (r.profile) updatedProfiles++; if (!r.complete) incomplete++;
      } catch (e) {
        const msg = RC.safeMessage(e, hide);
        console.error(`rescore: ${uid} 실패 — ${msg}`);
        errors.push({ user_id: uid, error: msg });
      }
    }
    console.log(`rescore: users=${ids.length} updatedSets=${updatedSets} updatedProfiles=${updatedProfiles} incomplete=${incomplete} errors=${errors.length} game=${VERSION.game}`);
    const body: Record<string, unknown> = { users: ids.length, updatedSets, updatedProfiles, ...VERSION };
    if (incomplete) body.incomplete = incomplete; // 보급 값을 모르는 날(자정 직전 「내일」 세트)이 남은 사람 수
    if (errors.length) body.errors = errors;
    return json(errors.length ? 500 : 200, body);
  } catch (e) {
    const msg = RC.safeMessage(e, hide);
    console.error(`rescore: 실패 — ${msg}`);
    return json(500, { error: msg, ...VERSION });
  } finally {
    if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  }
});
