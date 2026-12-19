# Usage: save https://www.basketball-reference.com/contracts/players.html, then
#   python3 tools/build_nbacontracts.py players.html nbacontracts.json
# Reduce Basketball-Reference's player contracts table to one line per player.
import re, json, sys, unicodedata, datetime, html as H
src, out = sys.argv[1], sys.argv[2]
h = open(src, encoding='utf-8', errors='replace').read()
t = h[h.find('id="player-contracts"'):]
t = t[:t.find('</table>')]
heads = re.findall(r'data-stat="(y\d)"[^>]*>\s*(\d{4})-(\d{2})', t[:t.find('</thead>')])
season_start = {k: int(a) for k, a, b in heads}          # y1 -> 2026 (the 2026-27 season)
def key(name):
    n = unicodedata.normalize('NFKD', name).encode('ascii', 'ignore').decode().lower()
    n = re.sub(r'\b(jr|sr|ii|iii|iv|v)\b', '', n)
    return re.sub(r'[^a-z]', '', n)
rows = re.findall(r'<tr[^>]*>(.*?)</tr>', t[t.find('<tbody>'):], re.S)
fa, seen, dup = {}, {}, set()
for r in rows:
    m = re.search(r'data-stat="player"[^>]*>(?:<a[^>]*>)+([^<]+)<', r)
    if not m: continue
    name = H.unescape(m.group(1)).strip()
    cells = re.findall(r'<td class="right ([^"]*)" data-stat="(y\d)"[^>]*>([^<]*)<', r)
    paid = [(season_start[s], cls.strip()) for cls, s, v in cells if v.strip() and s in season_start]
    if not paid: continue
    last, kind = paid[-1]
    opt = 'PO' if 'salary-pl' in kind else ('TO' if 'salary-tm' in kind else '')
    salary = re.search(r'data-stat="y1"[^>]*csk="(\d+)"', r)
    k = key(name)
    row = [last + 1, opt, last if opt else 0, int(salary.group(1)) if salary else 0, name]
    if k in seen:
        # A traded player is listed under both teams with the same deal; a different deal
        # under the same name is two people, and neither can be told apart, so both go.
        if seen[k][:3] != row[:3]: dup.add(k)
        continue
    # [free-agent summer, option on the last year, free-agent summer if that option is declined, this season's salary]
    seen[k] = row
for k in dup: seen.pop(k, None)
json.dump({'meta': {'source': 'Basketball-Reference player contracts', 'generated': datetime.date.today().isoformat(),
                    'players': len(seen), 'seasons': sorted(set(season_start.values()))},
           'fa': {k: v[:4] for k, v in seen.items()}}, open(out, 'w'), separators=(',', ':'))
print(len(rows), 'rows', len(seen), 'players', len(dup), 'ambiguous dropped')
for n in ['stephencurry', 'nikolajokic', 'jaysontatum', 'victorwembanyama', 'cooperflagg', 'lukadoncic']: print(n, seen.get(n))
