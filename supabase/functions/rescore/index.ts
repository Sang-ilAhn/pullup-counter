// rescore — Supabase Edge Function(Deno). 한 사람의 기록 전체를 game.js로 다시 계산해 sets.xp·profiles를 쓴다.
//
// 설계: docs/superpowers/plans/2026-12-23-phase1-rule-v2-ui.md Task 6·Task 0 결과, SQL supabase/migrations/2026-12-23-rule-v2.sql.
// - 규칙은 여기 없다. 점수·호봉·휘장·계급은 game.js(화면과 같은 파일), 계산 순서·쓰기 계획은 compute.js.
//   이 파일은 DB를 읽고 쓰는 일만 한다.
// - 연결: SUPABASE_DB_URL(postgres 역할) + npm:postgres. SQL 트리거는 current_user가 authenticated·anon이 아니면
//   규칙 검사를 건너뛰므로(닫힌 주 세트의 xp도 다시 쓸 수 있다), 이 연결로만 xp를 쓴다.
// - 사람마다 한 트랜잭션: rescore_lock(uid)로 같은 사람 동시 계산을 줄 세운 뒤 읽기 → 계산 → 바뀐 것만 쓰기.
// - 웹훅 무한 반복 방지(두 겹):
//   ① 바뀐 값이 없으면 아무것도 쓰지 않는다(writePlan + SQL의 `xp is distinct from`). 쓰지 않으면 다음 웹훅이 생기지 않는다.
//   ② 우리가 xp를 고치면 sets UPDATE 웹훅이 그 행마다 다시 오는데, xp만 바뀐 갱신은 DB에 붙지도 않고 바로 돌려보낸다(parseRequest).
// - 비밀값(RESCORE_SECRET)·DB 주소는 응답·로그에 찍지 않는다(safeMessage로 가림).
import postgres from 'npm:postgres@3.4.5';
// game.js·compute.js는 UMD라 ESM으로 읽히면 globalThis.PU·globalThis.PURescore를 만든다.
// 런타임이 CommonJS로 읽으면(module.exports) 전역 대신 default로 온다 — 두 경우 모두 받는다.
// 정적 import로 둔다 — 배포 번들러가 파일을 확실히 함께 싣도록(동적 import('./game.js')와 결과는 같다).
import * as gameMod from './game.js';
import * as computeMod from './compute.js';

// deno-lint-ignore no-explicit-any
const G = globalThis as any;
// deno-lint-ignore no-explicit-any
const PU = G.PU ?? (gameMod as any).default;
// deno-lint-ignore no-explicit-any
const RC = G.PURescore ?? (computeMod as any).default;
if (!PU || typeof PU.scoreHistory !== 'function' || !RC || typeof RC.compute !== 'function') {
  throw new Error('rescore: game.js·compute.js를 읽지 못했습니다(함수 폴더에 세 파일이 다 있는지 확인)');
}

type Sql = ReturnType<typeof postgres>;
// deno-lint-ignore no-explicit-any
type Tx = any; // postgres.TransactionSql — 태그 템플릿 호출만 쓴다

interface SetRow { id: string; at: string; mode: string; n: number; up: number | null; down: number | null;
  challenge: boolean; challenge_ok: boolean; target: number | null; xp: number | null }
interface ProfileRow { hobong: number | null; badge: string | null; rank_label: string | null; unlocked: number | null }
interface Outcome { sets: number; profile: boolean; complete: boolean }

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

async function rescoreUser(sql: Sql, uid: string): Promise<Outcome> {
  return await sql.begin(async (tx: Tx) => {
    await tx`select public.rescore_lock(${uid}::uuid)`;
    // 시각은 UTC ISO 문자열(ms)로 받는다 — 드라이버의 날짜 해석에 기대지 않는다. date 열도 모두 text로.
    const sets: SetRow[] = await tx`
      select s.id::text as id, to_char(s.at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at,
             s.mode, s.n, s.up::float8 as up, s.down::float8 as down, s.challenge, s.challenge_ok, s.target, s.xp
      from public.sets s where s.user_id = ${uid}::uuid order by s.at, s.id`;
    const leaves: string[] = (await tx`select l.start_day::text as d from public.leaves l where l.user_id = ${uid}::uuid`)
      .map((r: { d: string }) => r.d);
    const sick = await tx`select k.start_day::text as start_day, k.end_day::text as end_day
      from public.sick_leaves k where k.user_id = ${uid}::uuid`;
    const holidays: string[] = (await tx`select h.day::text as d from public.holidays h`).map((r: { d: string }) => r.d);
    const profRows: ProfileRow[] = await tx`select p.hobong, p.badge, p.rank_label, p.unlocked from public.profiles p where p.id = ${uid}::uuid`;
    const [{ today }] = await tx`select ((now() at time zone 'Asia/Seoul')::date)::text as today`;

    const base = { sets, leaves, sick: [...sick], holidays, now: Date.now() };
    const first = RC.compute(PU, { ...base, supply: {} });
    const supply: Record<string, number> = {};
    // 오늘(KST) 뒤의 날(자정 직전 「내일」 세트)은 supply_of가 예외를 내므로 부르지 않는다 — 보급 미정으로 계산(supplyDaysToFetch)
    for (const d of RC.supplyDaysToFetch(first.needSupplyDays, today) as string[]) {
      const [{ v }] = await tx`select public.supply_of(${d}::date) as v`;
      const num = Number(v); // int지만 드라이버가 문자열로 줘도 받는다
      if (v != null && Number.isFinite(num)) supply[d] = num;
    }
    const result = first.needSupplyDays.length ? RC.compute(PU, { ...base, supply }) : first;

    const plan = RC.writePlan(result, sets, profRows[0] ?? null);
    let updated = 0;
    if (plan.sets.length) {
      // 한 문장으로: 바뀐 세트만, 그 사람 것만, 값이 실제로 다를 때만
      const res = await tx`
        update public.sets s set xp = v.xp
        from jsonb_to_recordset(${JSON.stringify(plan.sets)}::jsonb) as v(id uuid, xp int)
        where s.id = v.id and s.user_id = ${uid}::uuid and s.xp is distinct from v.xp`;
      updated = res.count;
    }
    if (plan.profile) {
      const p = plan.profile as Record<string, string | number>;
      await tx`update public.profiles set ${tx(p, ...Object.keys(p))} where id = ${uid}::uuid`;
    }
    return { sets: updated, profile: !!plan.profile, complete: !!result.complete };
  });
}

Deno.serve(async (req: Request) => {
  const secret = Deno.env.get('RESCORE_SECRET') ?? '';
  const dbUrl = Deno.env.get('SUPABASE_DB_URL') ?? '';
  const hide: string[] = [secret, ...RC.urlSecrets(dbUrl)];

  if (req.method !== 'POST') return json(405, { error: 'POST만 받습니다' });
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
    if (e instanceof RC.BadRequest) return json(400, { error: RC.safeMessage(e, hide) });
    return json(500, { error: RC.safeMessage(e, hide) });
  }
  if (plan.skip) return json(200, { users: 0, updatedSets: 0, skipped: plan.skip });
  if (!dbUrl) { console.error('rescore: SUPABASE_DB_URL 없음'); return json(500, { error: 'DB 연결 설정이 없습니다' }); }

  // prepare:false — 트랜잭션 풀러(6543) 호환. 요청마다 연결을 열고 끝에 닫는다.
  // 생성도 try 안에서 한다 — 접속 문자열이 잘못돼 생성자가 던져도 문구를 가린 뒤 500으로 돌려준다.
  let sql: Sql | null = null;
  try {
    sql = postgres(dbUrl, { prepare: false, max: 1, connect_timeout: 10, idle_timeout: 5 });
    // 전원: 프로필이 있는 사람 + 세트만 있는 사람(프로필 없는 사람은 sets.xp만 고친다)
    const ids: string[] = plan.all
      ? (await sql`select id::text as id from public.profiles union select distinct user_id::text from public.sets order by 1`).map((r: { id: string }) => r.id)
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
    console.log(`rescore: users=${ids.length} updatedSets=${updatedSets} updatedProfiles=${updatedProfiles} incomplete=${incomplete} errors=${errors.length}`);
    const body: Record<string, unknown> = { users: ids.length, updatedSets, updatedProfiles };
    if (incomplete) body.incomplete = incomplete; // 보급 값을 모르는 날(자정 직후 세트 등)이 남은 사람 수
    if (errors.length) body.errors = errors;
    return json(errors.length ? 500 : 200, body);
  } catch (e) {
    const msg = RC.safeMessage(e, hide);
    console.error(`rescore: 실패 — ${msg}`);
    return json(500, { error: msg });
  } finally {
    if (sql) await sql.end({ timeout: 5 }).catch(() => {});
  }
});
