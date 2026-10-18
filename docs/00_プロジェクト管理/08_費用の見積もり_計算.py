YEN=150  # 1ドルの円（仮）
M={'haiku':(0.10,0.50,0.01),'sonnet':(2.00,10.00,0.20)}  # 入力・出力・キャッシュ読み $/MTok
SYS=1500  # 固定の指示（キャッシュ）
def call(model,new_in,out):
    i,o,c=M[model]; return (SYS*c+new_in*i+out*o)/1e6
kinds={'局ごと':(800,150,50),'半荘ごと':(3000,400,5),'手入力の日':(1500,400,2)}
for m in M:
    for k,(ni,ou,n) in kinds.items():
        per=call(m,ni,ou); day=per*n
        print(f"{m:6} {k:6} 1回 ${per:.5f} 1日1卓 ${day:.4f} = ¥{day*YEN:.1f}")
print()
scen={'個人・月4日1卓':(4,1),'個人・月8日1卓':(8,1),'サークル・月8日3卓':(8,3)}
net={'個人 ¥350':350*0.85,'サークル ¥750':750*0.85}
for m in M:
    for k in ('局ごと','半荘ごと'):
        ni,ou,n=kinds[k]; day=call(m,ni,ou)*n
        for s,(d,t) in scen.items():
            print(f"{m:6} {k:6} {s:16} ¥{day*d*t*YEN:7.1f}/月")
print({k:round(v) for k,v in net.items()})
free=call('sonnet',1500,400)*2*8*YEN; freeh=call('haiku',1500,400)*2*8*YEN
print(f"無料のグループ（月8日・1日2回）: sonnet ¥{free:.1f} haiku ¥{freeh:.2f}")
print(f"Supabase Pro $25 = ¥{25*YEN}")
