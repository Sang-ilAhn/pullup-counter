#!/usr/bin/env bash
# 비로그인(publishable) 키로 남의 기록을 읽거나 쓰지 못하는지 확인한다.
B=https://eyvpvinacwetyfoynxrd.supabase.co
K=sb_publishable_xtzIFNF91NDRfjuf20f-Gw_RmBiNz52
H=(-H "apikey: $K" -H "Content-Type: application/json")
echo "1) sets 읽기(permission denied여야 함):"; curl -s "${H[@]}" "$B/rest/v1/sets?select=id&limit=1"; echo
echo "2) sets 쓰기(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/sets" \
  -d '{"id":"00000000-0000-4000-8000-000000000000","user_id":"00000000-0000-4000-8000-000000000000","at":"2026-12-21T00:00:00Z","mode":"test","n":1,"xp":1}'
echo "3) profiles 읽기(permission denied여야 함):"; curl -s "${H[@]}" "$B/rest/v1/profiles?select=nickname"; echo
echo "4) leaderboard 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/leaderboard" -d '{"week_start":"2026-12-21"}'
echo "5) mileage_board 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/mileage_board" -d '{"unit":"week"}'
# 이야기·댓글·반응(2026-12-29): 원고·댓글·반응 표는 직접 못 읽고, 함수도 비로그인은 거부되어야 한다(원고 미리 읽기 방지)
for t in story_episodes story_comments story_series story_reactions story_superchats; do
  echo "6) $t 읽기(permission denied여야 함):"; curl -s "${H[@]}" "$B/rest/v1/$t?select=*&limit=1"; echo
done
for f in story_list story_series story_reaction_list; do
  echo "7) $f 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/$f" -d '{}'
done
echo "8) story_read 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/story_read" -d '{"eid":"s1-00"}'
echo "9) unit_notices 표 읽기(permission denied여야 함):"; curl -s "${H[@]}" "$B/rest/v1/unit_notices?select=*&limit=1"; echo
echo "10) unit_notices() 비로그인 호출(실제 공지만 와야 함, 200):"; curl -s "${H[@]}" -X POST "$B/rest/v1/rpc/unit_notices" -d '{}' | head -c 300; echo
echo "11) story_views 표 읽기(permission denied여야 함):"; curl -s "${H[@]}" "$B/rest/v1/story_views?select=*&limit=1"; echo
echo "12) story_view_list 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/story_view_list" -d '{}'
echo "13) story_can_read 비로그인 호출(거부되어야 함):"; curl -s -o /dev/null -w "%{http_code}\n" "${H[@]}" -X POST "$B/rest/v1/rpc/story_can_read" -d '{"eid":"s1-05"}'
