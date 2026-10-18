# 08_費用の見積もり.md の計算。python -X utf8 で回す
YEN = 150  # 1ドルの円（仮）
SYS = 1500  # 固定の指示（キャッシュに載せる）
# 入力・出力・キャッシュの読み込み（$/100万トークン）
M = {
    'Claude Haiku 5.5':  (0.10, 0.50, 0.01),   # キャッシュは入力の1割で仮定
    'Claude Sonnet 5.5': (2.00, 10.00, 0.20),
    'GPT-6 luna':        (0.10, 0.50, 0.01),
    'GPT-5 nano':        (0.05, 0.40, 0.005),
    'GPT-6 sol':         (2.00, 10.00, 0.20),
    'Gemini 2.5 Flash-Lite': (0.10, 0.40, 0.01),  # 有料の枠。キャッシュの保管料（1時間 $1/100万）は小さいので外した
    'Gemini 3.1 Flash-Lite': (0.25, 1.50, 0.025),
}
# 毎回の入力・出力・1日1卓の回数
KINDS = {
    '局ごと':          (800, 150, 50),
    '半荘ごと':        (3000, 400, 5),
    '半荘ごと＋見どころ': (4000, 500, 5),
    '手入力の日':      (1500, 400, 2),
}
SCEN = {'個人・月8日1卓': (8, 1), 'サークル・月8日3卓': (8, 3)}

def call(model, new_in, out):
    i, o, c = M[model]
    return (SYS * c + new_in * i + out * o) / 1e6

for m in M:
    for k in ('局ごと', '半荘ごと', '半荘ごと＋見どころ'):
        ni, ou, n = KINDS[k]
        day = call(m, ni, ou) * n
        row = ' '.join(f"{s}={day*d*t*YEN:6.1f}円" for s, (d, t) in SCEN.items())
        print(f"{m:18} {k:10} {row}")
    ni, ou, n = KINDS['手入力の日']
    print(f"{m:18} 無料・手入力の日（月8日） {call(m, ni, ou)*n*8*YEN:.2f}円")
print('手取り（手数料15%）: 個人', round(350*0.85), '円 サークル', round(750*0.85), '円')
print('Supabase Pro $25 =', 25*YEN, '円')
