import re,sys,os
# Bumps every cache-busting version in the app so phones fetch the new data.
R=sys.argv[1] if len(sys.argv)>1 else '.'
inc=lambda m: m.group(1)+str(int(m.group(2))+1)+m.group(3)
files=['quiz.js','quiz.html','listen.js','game.js','speak.js','families.js','listen.html','game.html','speak.html','families.html','service-worker.js']
for f in files:
    p=os.path.join(R,f)
    if not os.path.exists(p): continue
    s=open(p).read(); o=s
    s=re.sub(r'(\.(?:js|json|css)\?v=)(\d+)(\b)',inc,s)
    s=re.sub(r'(const (?:APP|DICT|DATA|EAR|PAST|FAM)_VERSION = "?)(\d+)("?;)',inc,s)
    s=re.sub(r'(zwords-static-v\d+-listen)(\d+)(")',inc,s)
    if s!=o: open(p,'w').write(s)
print('bumped')
