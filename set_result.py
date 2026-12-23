# set_result.py ID STATUS "ACTUAL" [screenshot names...]  - updates one case in the Results copy only (locked, atomic).
import zipfile,re,sys,math,os,fcntl
from xml.sax.saxutils import escape
D=os.path.dirname(os.path.dirname(os.path.abspath(__file__))); F=D+'/KEOS_Pods_Chats_Results.xlsx'
id,st,ac,*sh=sys.argv[1:]
assert st in ('Not run','Pass','Fail','Blocked',"Don't know whether it worked or not"),st
for s in sh: assert os.path.exists(f'{D}/evidence/{s}.png'),'missing screenshot '+s
lines=math.ceil(len(ac)/38)+1
if sh:
    x=('Screenshot: ' if len(sh)==1 else 'Screenshots: ')+', '.join(s+'.png' for s in sh); ac+='\n'+x; lines+=math.ceil(len(x)/36)
with open(D+'/safeguard/.results.lock','w') as lk:
    fcntl.flock(lk,fcntl.LOCK_EX)
    z=zipfile.ZipFile(F); f='xl/worksheets/sheet1.xml' if id.startswith('PD-') else 'xl/worksheets/sheet2.xml'; t=z.read(f).decode()
    m=re.findall(rf'<c r="A(\d+)"[^>]*><is><t>{re.escape(id)}</t>',t); assert len(m)==1,id; r=m[0]
    def one(p,v):
        global t
        t,n=re.subn(p,lambda _:v,t,flags=re.S); assert n==1,p
    one(rf'<c r="F{r}" s="2" t="inlineStr"><is><t>[^<]*</t></is></c>',f'<c r="F{r}" s="2" t="inlineStr"><is><t>{escape(st)}</t></is></c>')
    one(rf'<c r="G{r}" s="2" t="(?:n"></c>|inlineStr"><is><t[^>]*>[^<]*</t></is></c>)',f'<c r="G{r}" s="2" t="inlineStr"><is><t xml:space="preserve">{escape(ac)}</t></is></c>')
    h=max(16,lines*13+3); one(rf'<row r="{r}" ht="[\d.]+"',f'<row r="{r}" ht="{h}"')
    with zipfile.ZipFile(F+'.tmp','w',zipfile.ZIP_DEFLATED) as o:
        for i in z.infolist(): o.writestr(i,t.encode() if i.filename==f else z.read(i))
    os.replace(F+'.tmp',F)
print('saved',id,st)
