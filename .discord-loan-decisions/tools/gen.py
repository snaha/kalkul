# Draws the example charts for decisions 5-7 and renders them to PNG with headless Chrome.
# Usage, from anywhere: python3 .discord-loan-decisions/tools/gen.py [outDir]
# outDir defaults to .discord-loan-decisions/. Set CHROME to use another Chrome binary.
import sys, os, re, subprocess, tempfile, pathlib
from decimal import Decimal as D, getcontext
getcontext().prec=40
HERE=pathlib.Path(__file__).resolve().parent
OUT=pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else HERE.parent
HTML=pathlib.Path(tempfile.mkdtemp(prefix='kalkul-charts-'))
CHROME=os.environ.get('CHROME','/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')
RENDER=['5-yearly-1-january','6-extra-repayment','7-new-installment']
BG='#1e1f22'; CARD='#2b2d31'; FG='#f2f3f5'; MUTED='#a5a8ae'; GRID='#3f4147'
GREEN='#3ba55d'; BLUE='#5b8def'; ORANGE='#f0a33a'; RED='#ed4245'; GREY='#80848e'
FONT="-apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"

# Calendar year and month of the k-th payment; payment 1 = Oct 2026.
def ym(k): t=9+k-1; return 2026+t//12, t%12+1
def fmt(x): return f"{x:,.0f}"

# Month-by-month balance of the mortgage. At payment 25 (Oct 2028) change(balance, payment)
# returns the new payment and an extra repayment.
def mortgage(change):
    r=D('0.045')/12; bal=D('391949'); inst=D('2013.45'); pts={2026+9/12:float(bal)}
    k=0; ys=[]
    while k<350 and bal>0:
        k+=1
        if k==25: inst,extra=change(bal,inst); bal-=extra
        i=bal*r
        pay=inst if (k<350 and bal+i>inst) else bal+i
        bal=bal+i-pay
        if bal<0: bal=D(0)
        y,m=ym(k)
        pts[y+m/12]=float(bal)
    return pts
r=D('0.045')/12
def pmt(b,n): return b*r/(1-(1+r)**(-n))
# The series drawn in images 6 and 7.
base=mortgage(lambda b,i:(i,D(0)))
A=mortgage(lambda b,i:(pmt(b-50000,326),D(50000)))
B=mortgage(lambda b,i:(i,D(50000)))
hi=mortgage(lambda b,i:(D(2500),D(0)))
lo=mortgage(lambda b,i:(D(1800),D(0)))

# Balance-over-time chart as inline SVG. annotations: (x, value, text, colour, anchor, dy[, dx, dot]).
def line_chart(series, w=1100, h=470, y_max=None, x0=2026, x1=2056, title='', annotations=()):
    L,R,T,Bm=90,30,30,50
    y_max=y_max or max(max(s['pts'].values()) for s in series)
    X=lambda x: L+(x-x0)/(x1-x0)*(w-L-R)
    Y=lambda v: T+(1-v/y_max)*(h-T-Bm)
    o=[f'<svg width="{w}" height="{h}" xmlns="http://www.w3.org/2000/svg" font-family="{FONT}">']
    for i in range(5):
        v=y_max*i/4; o.append(f'<line x1="{L}" x2="{w-R}" y1="{Y(v)}" y2="{Y(v)}" stroke="{GRID}"/>')
        o.append(f'<text x="{L-10}" y="{Y(v)+5}" fill="{MUTED}" font-size="15" text-anchor="end">{fmt(v)}</text>')
    step=5 if x1-x0>12 else 1
    for x in range(x0,x1+1,step):
        o.append(f'<text x="{X(x)}" y="{h-Bm+28}" fill="{MUTED}" font-size="15" text-anchor="middle">{x}</text>')
    for s in series:
        pts=sorted(s['pts'].items())
        d=' '.join(f"{'M' if j==0 else 'L'}{X(x):.1f},{Y(v):.1f}" for j,(x,v) in enumerate(pts))
        dash=' stroke-dasharray="8 6"' if s.get('dash') else ''
        o.append(f'<path d="{d}" fill="none" stroke="{s["color"]}" stroke-width="{s.get("width",3.5)}"{dash} stroke-linejoin="round"/>')
    for a in annotations:
        x,v,text,color,anchor,dy=a[:6]; dx=a[6] if len(a)>6 else 12; dot=a[7] if len(a)>7 else True
        if dot: o.append(f'<circle cx="{X(x)}" cy="{Y(v)}" r="6" fill="{color}"/>')
        o.append(f'<text x="{X(x)+(dx if anchor=="start" else -dx)}" y="{Y(v)+dy}" fill="{color}" font-size="16" font-weight="600" text-anchor="{anchor}">{text}</text>')
    o.append('</svg>'); return ''.join(o)

# Legend row: items are (colour, label, dashed).
def legend(items):
    return '<div class="legend">'+''.join(f'<span><i style="background:{c}{";opacity:.8" if d else ""}"></i>{t}</span>' for c,t,d in items)+'</div>'

# Writes one image as an HTML page. The page puts its content height in <title>, which render()
# reads to size the screenshot. WIDTH remembers each page's width.
WIDTH={}
def page(name, title, sub, body, w=1200):
    html=f'''<!doctype html><html><head><meta charset="utf-8"><style>
    body{{margin:0;background:{BG};color:{FG};font-family:{FONT};width:{w}px}}
    .wrap{{padding:36px 44px 40px}} h1{{font-size:30px;margin:0 0 6px;font-weight:700}}
    .sub{{color:{MUTED};font-size:18px;margin-bottom:24px;line-height:1.4}}
    .legend{{display:flex;flex-wrap:wrap;gap:22px;font-size:17px;margin:4px 0 14px}}
    .legend i{{display:inline-block;width:22px;height:5px;border-radius:3px;margin-right:8px;vertical-align:middle}}
    .cards{{display:flex;gap:18px}} .card{{background:{CARD};border-radius:12px;padding:20px 22px;flex:1;border:2px solid transparent}}
    .card.pick{{border-color:{GREEN}}} .tag{{font-size:14px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;color:{MUTED};margin-bottom:8px}}
    .card.pick .tag{{color:{GREEN}}} .card h3{{margin:0 0 12px;font-size:21px}} .row{{display:flex;justify-content:space-between;font-size:18px;padding:5px 0;border-bottom:1px solid {GRID}}}
    .row:last-of-type{{border:0}} .v{{font-variant-numeric:tabular-nums;font-weight:600}} .neg{{color:{RED}}} .note{{color:{MUTED};font-size:16px;margin-top:12px;line-height:1.4}}
    .big{{font-size:28px;font-weight:700}} .flag{{display:inline-block;background:#4a3a1a;color:{ORANGE};border-radius:6px;padding:3px 9px;font-size:15px;margin-top:10px}}
    .col{{flex:1}} ul{{margin:8px 0 0;padding-left:20px;font-size:18px;line-height:1.6}} code{{background:#1e1f22;padding:1px 6px;border-radius:4px;font-size:16px}}
    .arrow{{align-self:center;font-size:34px;color:{MUTED}}}
    </style></head><body><div class="wrap"><h1>{title}</h1><div class="sub">{sub}</div>{body}</div><script>document.title=Math.ceil(document.querySelector('.wrap').getBoundingClientRect().height)</script></body></html>'''
    (HTML/(name+'.html')).write_text(html)
    WIDTH[name]=w

# Pages 1-4 are earlier drafts, no longer posted; only RENDER's pages become PNGs.
# 1 dashboard shortfall
def card(tag,title,rows,note='',pick=False,extra=''):
    rs=''.join(f'<div class="row"><span>{a}</span><span class="v {c}">{b}</span></div>' for a,b,c in rows)
    return f'<div class="card{" pick" if pick else ""}"><div class="tag">{tag}</div><h3>{title}</h3>{rs}{extra}<div class="note">{note}</div></div>'
page('1-dashboard-shortfall','1 · Dashboard: a loan payment cash can’t cover',
 'Recorded on 1 Oct: cash 1,500, loan 120,000 at 0% paying 1,000 a month, nothing else coming in. The dashboard on 1 Jan has carried 3 installments (3,000) forward.',
 '<div class="cards">'+
 card('We went with','Cash stops at 0, loan paid down anyway',[('Cash','0',''),('Loan owed','117,000',''),('Unpaid','not tracked','')],'Today’s behaviour. The figures are an estimate until the next record. No new state on a loan.',True)+
 card('Option B (proposal’s pick)','Unpaid part stays owed',[('Cash','0',''),('Loan owed','118,500',''),('Unpaid','1,500','')],'Accurate, but adds an “unpaid” state to every loan that only this estimate could create.',extra='<div class="flag">⚠ Loan flagged: needs an update</div>')+
 card('Option C','Cash goes negative',[('Cash','−1,500','neg'),('Loan owed','117,000',''),('Unpaid','in cash','')],'Simple, but cash below 0 is not something you can hold.')+
 '</div>')

# 2 build order
steps=[('Part 1','Engine fixes + a form that keeps a mortgage’s figures',GREY),('Part 2 · block 3 (first)','Dated changes: new rate at fixation end, extra repayment, new installment',GREEN),('Part 2 · blocks 1 + 2','How a loan is repaid (interest only, nothing until the end) + what happens at term end',BLUE)]
body='<div class="cards">'+'<div class="arrow">→</div>'.join(f'<div class="card" style="border-color:{c}"><div class="tag" style="color:{c}">{t}</div><div style="font-size:19px;line-height:1.45">{d}</div></div>' for t,d,c in steps)+'</div>'
body+='<div class="note" style="font-size:17px;margin-top:20px">Option considered: put the fixation ending into Part 1. Rejected: it’s the same mechanism as the other dated changes, and keeping Part 1 to the six fixes lets them land as they are. Building block 3 first still finishes mortgages, the most common loan, before anything else.</div>'
page('2-build-order','2 · Dated changes come first in Part 2','Order of work once Part 1 is done.',body)

# 3 fact vs plan
body='<div class="cards"><div class="card pick" style="border-color:'+BLUE+'"><div class="tag" style="color:'+BLUE+'">Financial data (facts, on the statement)</div><h3>House mortgage</h3>'+''.join(f'<div class="row"><span>{a}</span><span class="v">{b}</span></div>' for a,b in [('Balance','391,949'),('Rate','4.5 %'),('Installment','2,013.45'),('<b>Loan ends</b>','<b>Nov 2055</b>'),('<b>Fixation ends</b>','<b>Oct 2028</b>')])+'<div class="note">The bank fixes these dates. Every plan needs them, so they are typed once.</div></div><div class="arrow">→<div style="font-size:14px;text-align:center">copied when<br>a plan is made</div></div><div class="card pick" style="border-color:'+GREEN+'"><div class="tag" style="color:'+GREEN+'">Projection (plans, per scenario)</div><h3>Plan “Rates go up”</h3>'+''.join(f'<div class="row"><span>{a}</span><span class="v">{b}</span></div>' for a,b in [('Oct 2028','new rate 5.5 %'),('Oct 2028','extra repayment 50,000'),('Jan 2030','new installment 2,500')])+'<div class="note">Starts with a new-rate entry in the fixation month at today’s rate, for you to edit. Two plans can expect different rates.</div></div></div>'
body+='<div class="cards" style="margin-top:18px">'+card('Option','Everything in the projection',[],'Fixation month typed again in every new plan.')+card('Option','Everything in financial data',[],'A guessed future rate would sit next to facts, and every plan would share it.')+card('We went with','Split by fact and plan',[],'Narrows “financial data carries no planned timing”: a contract date is not planned timing.',True)+'</div>'
page('3-fact-vs-plan','3 · Contract dates in financial data, plans in a projection','Where a loan’s dated changes are stored.',body)

# 4 extend / refinance (land loan)
ext_once={2026:182000,2035.25:182000}
ext_forever={2026:182000,2051:182000}
rr=D('0.05')/12; P=D(182000); n=240; m=P*rr/(1-(1+rr)**(-n)); bal=P; ref={2026:182000.0,2031:182000.0}
for k in range(1,241):
    bal=bal+bal*rr-m
    ref[2031+k/12]=max(float(bal),0)
chart=line_chart([{'pts':ext_forever,'color':GREY,'dash':True,'width':2.5},{'pts':ref,'color':BLUE},{'pts':ext_once,'color':GREEN}],x0=2026,x1=2051,y_max=200000,h=420,
 annotations=[(2031,182000,'term ends Dec 2030',MUTED,'end',-14),(2035.25,182000,'extended term ends Mar 2035 → term-end rule applies again',GREEN,'start',-14),(2038.5,150000,f'Refinance: you type 5 % / 20 y → {float(m):,.2f} a month',BLUE,'start',-10,0,False)])
body=legend([(GREEN,'Extend: repeats the original 51 months once (picked)',False),(BLUE,'Refinance: rate and term typed by you (picked: no suggestion)',False),(GREY,'Option: Extend repeats forever — the loan never falls due',True)])+chart
body+='<div class="note" style="font-size:17px">Land loan: 182,000 at 1.75 %, interest only (265.42 a month), principal due after 51 months. Refinance options considered: pre-fill today’s rate, or a market rate. Rejected: any rate Kalkul proposes is a guess shown as a fact. Names and Figma frames are still to be drawn.</div>'
page('4-extend-refinance','4 · Extend repeats the term once; Refinance asks for its figures','What happens to the land loan when its term ends.',body)

# 5 yearly 1 Jan
w,h=1100,330; L,R=290,30; x0=2027+4/12; x1=2032+5/12+0.25
X=lambda t: L+(t-x0)/(x1-x0)*(w-L-R)
o=[f'<svg width="{w}" height="{h}" xmlns="http://www.w3.org/2000/svg" font-family="{FONT}">']
for y in range(2028,2033):
    o.append(f'<line x1="{X(y)}" x2="{X(y)}" y1="20" y2="{h-40}" stroke="{GRID}"/><text x="{X(y)}" y="{h-14}" fill="{MUTED}" font-size="15" text-anchor="middle">Jan {y}</text>')
rows=[('Dashboard',[2028,2029,2030,2031,2032],GREY,['','','','','']),('Plan, picked: 1 Jan',[2028,2029,2030,2031,2032],GREEN,['8,026','6,134','4,128','2,001','0']),('Option: contract anniversary',[2028+4/12,2029+4/12,2030+4/12,2031+4/12,2032+4/12],ORANGE,['','','','',''])]
for i,(lab,ts,c,vals) in enumerate(rows):
    yy=60+i*85
    o.append(f'<text x="{L-20}" y="{yy+5}" fill="{FG}" font-size="17" text-anchor="end">{lab}</text><line x1="{L}" x2="{w-R}" y1="{yy}" y2="{yy}" stroke="{GRID}" stroke-width="2"/>')
    for t,v in zip(ts,vals):
        if t<=x1: o.append(f'<circle cx="{X(t)}" cy="{yy}" r="9" fill="{c}"/>')
        if v: o.append(f'<text x="{X(t)}" y="{yy+32}" fill="{c}" font-size="15" text-anchor="middle">{v} owed</text>')
o.append(f'<circle cx="{X(2027+4/12)}" cy="145" r="7" fill="none" stroke="{FG}" stroke-width="2"/><text x="{X(2027+4/12)+12}" y="125" fill="{FG}" font-size="15">loan taken May 2027</text>')
o.append('</svg>')
body=''.join(o)+'<div class="note" style="font-size:17px">10,000 borrowed at 6 % in May 2027, paid back at 2,373.96 a year for 5 years. Green: the amount still owed after each payment. With the anniversary (orange) the plan pays in May, while the dashboard pays in January.</div>'
page('5-yearly-1-january','5 · A yearly payment falls on 1 January, in plans too','When the yearly installment is paid.',body)

# 6 extra repayment
chart=line_chart([{'pts':base,'color':GREY,'dash':True,'width':2.5},{'pts':B,'color':ORANGE},{'pts':A,'color':GREEN}],y_max=400000,
 annotations=[(2028+10/12,328323,'',FG,'end',0),(2049+10/12,0,'',ORANGE,'end',0),(2055+11/12,0,'',GREEN,'end',0)])
body=legend([(GREEN,'Picked: installment drops to 1,746.81, still ends Nov 2055',False),(ORANGE,'Option: installment stays 2,013.45, ends Oct 2049',False),(GREY,'No extra repayment',True)])+chart
body+='<div class="note" style="font-size:17px">House mortgage, 391,949 at 4.5 %, 2,013.45 a month to Nov 2055. Interest after Oct 2028: 241,138 picked vs 180,258 with the shorter term. Picked because a new rate already keeps the end month, so every change works the same way, and the end month is a contract date. To end sooner instead, add a new installment of 2,013.45 from the same month (decision 7).</div>'
page('6-extra-repayment','6 · An extra repayment lowers the installment, the end month stays','What 50,000 paid extra in Oct 2028 does to the house mortgage.',body)

# 7 new installment
chart=line_chart([{'pts':base,'color':GREY,'dash':True,'width':2.5},{'pts':hi,'color':GREEN},{'pts':lo,'color':ORANGE}],y_max=400000,
 annotations=[(2047+5/12,0,'',GREEN,'start',0),(2055+10/12,137328,'',ORANGE,'end',0)])
body=legend([(GREEN,'2,500 a month from Oct 2028: repaid May 2047',False),(ORANGE,'1,800 a month from Oct 2028: last payment 137,328 in Nov 2055',False),(GREY,'2,013.45 as before',True)])+chart
body+='<div class="cards" style="margin-top:6px">'+card('We went with','End month stays, both figures as typed',[],'Higher repays early; lower leaves a bigger last payment, and the projection stops there if cash can’t pay it. Same rule as a recorded loan (#527).',True)+card('Option','End month moves to fit',[],'1,800 would push the end from Nov 2055 to Apr 2063. A contract date changed silently.')+card('Option','Installment recalculated',[],'Overrides the figure you typed — what #527 stopped doing on recorded loans.')+'</div>'
page('7-new-installment','7 · A new installment keeps the end month','The house mortgage with a different installment from Oct 2028.',body)

# Renders a page to <OUT>/<name>.png at 2x: first reads its height, then screenshots it.
def render(name):
    src=(HTML/(name+'.html')).as_uri()
    base=[CHROME,'--headless=new','--hide-scrollbars','--force-device-scale-factor=2']
    dom=subprocess.run(base+['--dump-dom',src],capture_output=True,text=True,check=True).stdout
    h=int(re.search(r'<title>(\d+)</title>',dom).group(1))
    out=OUT/(name+'.png')
    subprocess.run(base+[f'--window-size={WIDTH[name]},{h}',f'--screenshot={out}',src],capture_output=True,check=True)
    print('saved',out)

for name in RENDER: render(name)
