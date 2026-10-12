# シンボルの SVG 下書きを作る（jong-key TBD-004）。使い方: python gen_symbol_svg.py <出力先フォルダ>
# 座標は 02_JONGKEY_symbol_master_1254.png から測った値。角度・隙間・鍵穴は下の定数で調整する
import sys, math
out_dir=sys.argv[1]
R=math.tan(math.radians(44))   # 右上がりの斜め（旗・縦線の上下・Jの帯・Kの腕）
F=math.tan(math.radians(51))   # 右下がりの斜め（Kの脚）
T=math.tan(math.radians(41))   # 旗と中央の縦線の上下の切り口
G=12                            # パーツ間の隙間
SX0,SX1=533,690                 # 中央の縦線
JR=SX0-G                        # Jの部品の右端
KL=SX1+15                       # Kの部品の左端
def up(x,y,tx,m=None): return y-(tx-x)*(R if m is None else m)
P={}
P["stem"]=[(SX0,up(SX1,61,SX0,T)),(SX1,61),(SX1,up(SX0,1062,SX1,T)),(SX0,1062)]
P["flag"]=[(JR-(425-205)/T,425),(JR,205),(JR,312),(JR-(425-312)/T,425)]
P["j_gold_v"]=[(421,up(JR,331,421)),(JR,331),(JR,727),(421,up(JR,727,421))]
hy=727+8/math.cos(math.atan(R))  # Jの黒の三角の斜辺（金の縦の帯の下辺と平行）
P["j_black"]=[(JR-(1035-hy)/R,1035),(JR,hy),(JR,1035)]
P["j_gold_s"]=[(58,1035),(408,1035-350*R),(408,1035-208*R),(200,1035)]
P["k_gold_arm"]=[(KL,502),(KL+186/R,316),(1062,316),(KL,316+(1062-KL)*R)]
P["k_black_arm"]=[(1062,316),(1116,316),(733,316+(1116-733)*R),(KL,316+(1062-KL)*R)]
P["k_gold_leg"]=[(KL,680),(KL+355/F,1035),(KL+197/F,1035),(KL,838)]
P["k_black_leg"]=[(1002-331/F,704),(1147-402/F,633),(1147,1035),(1002,1035)]
GOLD=["j_gold_v","j_gold_s","k_gold_arm","k_gold_leg"]
def inset(poly,d):
    # 凸多角形を内側へ d だけ寄せる（各辺を平行移動して交点を取る）
    n=len(poly); area=sum(poly[i][0]*poly[(i+1)%n][1]-poly[(i+1)%n][0]*poly[i][1] for i in range(n))
    s=1 if area>0 else -1; lines=[]
    for i in range(n):
        (x1,y1),(x2,y2)=poly[i],poly[(i+1)%n]; dx,dy=x2-x1,y2-y1; L=math.hypot(dx,dy)
        nx,ny=-dy/L*s,dx/L*s; lines.append(((x1+nx*d,y1+ny*d),(dx,dy)))
    pts=[]
    for i in range(n):
        (p,v),(q,w)=lines[i-1],lines[i]
        den=v[0]*w[1]-v[1]*w[0]; t=((q[0]-p[0])*w[1]-(q[1]-p[1])*w[0])/den
        pts.append((p[0]+v[0]*t,p[1]+v[1]*t))
    return pts
def path(poly): return "M"+" L".join("%.1f %.1f"%p for p in poly)+" Z"
KH_R=62
# 鍵穴: 半径 62 の丸（中心 611,493）の左下(589,551)から大きい弧で右下(633,551)へ回り、下端 782 の台形へ。台形の下端は縦線の左右に 22 ずつ黒を残す
keyhole="M589 551 A%d %d 0 1 1 633 551 L667 782 L555 782 Z"%(KH_R,KH_R)
defs='''<defs>
  <linearGradient id="gold" gradientUnits="userSpaceOnUse" x1="80" y1="1040" x2="1120" y2="320">
    <stop offset="0" stop-color="#7A5206"/><stop offset=".3" stop-color="#A87A1C"/>
    <stop offset=".55" stop-color="#E0B445"/><stop offset=".75" stop-color="#F6D46A"/>
    <stop offset=".9" stop-color="#D9A93C"/><stop offset="1" stop-color="#B8862A"/>
  </linearGradient>
  <linearGradient id="goldEdge" gradientUnits="userSpaceOnUse" x1="80" y1="1040" x2="1120" y2="320">
    <stop offset="0" stop-color="#5E3B00"/><stop offset="1" stop-color="#8E6107"/>
  </linearGradient>
  <linearGradient id="blackEdge" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="1254" y2="1254">
    <stop offset="0" stop-color="#3A3A3A"/><stop offset="1" stop-color="#1A1A1A"/>
  </linearGradient>
</defs>'''
def build(bevel, bg=None, mono=False):
    body=[]
    for k,poly in P.items():
        g=k in GOLD
        if mono: fill,edge="#000","#000"
        else: fill,edge=("url(#gold)","url(#goldEdge)") if g else ("#0B0B0B","url(#blackEdge)")
        if k=="stem":
            if bevel and not mono:
                body.append('<path fill="%s" fill-rule="evenodd" d="%s %s"/>'%(edge,path(poly),keyhole))
                body.append('<path fill="%s" fill-rule="evenodd" d="%s %s"/>'%(fill,path(inset(poly,7)),keyhole))
            else:
                body.append('<path fill="%s" fill-rule="evenodd" d="%s %s"/>'%(fill,path(poly),keyhole))
        else:
            if bevel and not mono:
                body.append('<path fill="%s" d="%s"/>'%(edge,path(poly)))
                body.append('<path fill="%s" d="%s"/>'%(fill,path(inset(poly,7))))
            else:
                # 単色ではKの腕の金と黒が1つに溶けるので、黒の帯を細らせて隙間を作る
                shape=inset(poly,5) if (mono and k=="k_black_arm") else poly
                body.append('<path fill="%s" d="%s"/>'%(fill,path(shape)))
    bgr='<rect width="1254" height="1254" fill="%s"/>'%bg if bg else ""
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1254 1254" width="1254" height="1254">\n%s\n%s\n<g id="symbol">\n%s\n</g>\n</svg>\n'%(defs,bgr,"\n".join(body))
open(out_dir+"/04_JONGKEY_symbol_draft_flat.svg","w").write(build(False,"#FFFFFF"))
open(out_dir+"/03_JONGKEY_symbol_draft_bevel.svg","w").write(build(True,"#FFFFFF"))
open(out_dir+"/05_JONGKEY_symbol_draft_mono.svg","w").write(build(False,None,True))
print("ok")
