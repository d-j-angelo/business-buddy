import re, json, sys
raw = open("ced.txt").read().split("\n")
lines=[]
for l in raw:
    m=re.match(r"^(\d\.\d+\.[A-Z]) (\d\.\d+\.[A-Z]\.\d+)\s*$", l.strip())
    lines.append(l)
SEEN={}
# unit names
UNITS = {"1":"Businesses, Competition, and New Ideas","2":"Marketing","3":"Saving, Borrowing, Business Finance, and Accounting","4":"Management and Strategy","5":"Personal Goals, Budgeting, and Investing"}
STOP = re.compile(r"^(ESSENTIAL KNOWLEDGE|LEARNING OBJECTIVE|BUSINESS CASE|PROJECT LINK|EXCLUSION STATEMENT|=====PAGE|continued on next page|Required Course Content|AP Business with Personal Finance|UNIT\s*$|UNIT AT A GLANCE|TOPIC \d|\d{1,3}\s*$|\*)")
HEADER = re.compile(r"^(Businesses, Competition, and New Ideas|Marketing|Personal Saving and Borrowing|Business Finance and Accounting|Management and Strategy|Personal Goals, Budgeting, and Investing|\d)\s*$")
LO = re.compile(r"^(\d\.\d+\.[A-Z])\s*(.*)$")
EK = re.compile(r"^(\d\.\d+\.[A-Z]\.\d+)\s*(.*)$")
topics = {}; los = {}; eks = {}
cur = None; i = 0
start = next(k for k,l in enumerate(lines) if l.startswith("TOPIC 1.1"))
end = next(k for k,l in enumerate(lines) if k>start and "Guide to Teaching with Cases" in l) - 30
def grab(k, first):
    txt = [first] if first.strip() else []
    k += 1
    while k < end:
        l = lines[k].strip()
        if STOP.match(l) or LO.match(l) or EK.match(l) or HEADER.match(l): break
        txt.append(l); k += 1
    s=" ".join(t for t in txt if t).replace(" -", "-").strip()
    s=re.split(r" ?PERSONAL FINANCE LINK", s)[0].strip()
    return s, k
k = start
while k < end:
    l = lines[k].strip()
    m = re.match(r"^TOPIC (\d\.\d+)", l)
    if m:
        cur = m.group(1); title=[]; j=k+1
        while j<end and len(title)<4:
            t=lines[j].strip()
            if t in ("Required Course Content","continued on next page") or t.startswith(("LEARNING","AP Business","UNIT")) or HEADER.match(t) or LO.match(t):
                if title: break
                j+=1; continue
            title.append(t); j+=1
        topics.setdefault(cur, " ".join(title).strip())
        k += 1; continue
    if "UNIT AT A GLANCE" in l: cur=None
    m = EK.match(l)
    if m and cur:
        txt, k = grab(k, m.group(2))
        SEEN.setdefault(m.group(1),[]).append(txt)
        if len(txt) >= 40 or len(txt) > len(eks.get(m.group(1), "")): eks[m.group(1)] = txt
        continue
    m = LO.match(l)
    if m and cur and m.group(1).startswith(cur+"."):
        txt, k = grab(k, m.group(2))
        if len(txt) >= 25 or len(txt) > len(los.get(m.group(1), "")): los[m.group(1)] = txt
        continue
    k += 1
OVR_LO={"4.2.B":"Develop or interpret financial and nonfinancial KPIs to monitor a business’s financial health and progress toward goals."}
OVR_EK={"4.2.B.1":"Businesses monitor financial health using a variety of KPIs, such as revenue, gross profit, gross profit margin, operating profit, operating profit margin, COGS, operating expenses, and cash flow.",
"4.2.B.2":"Businesses measure progress toward marketing and sales goals using a variety of KPIs, such as customer acquisition cost, customer lifetime value, customer satisfaction ratings, customer retention data, total sales, and market share.",
"4.2.B.3":"Businesses measure progress toward operations goals using a variety of KPIs, such as per-unit cost, delivery cost, order accuracy, and percentage of deliveries received on time."}
los.update(OVR_LO); eks.update(OVR_EK)
for t in topics: topics[t]=topics[t].replace("ontinued on next page","").replace("continued on next page","").strip()
out = {"course":"AP Business with Personal Finance","units":[]}
for u in sorted(UNITS):
    unit = {"id":u,"name":UNITS[u],"topics":[]}
    for t in sorted([t for t in topics if t.split(".")[0]==u], key=lambda x:int(x.split(".")[1])):
        tl = {"id":t,"name":topics[t],"los":[]}
        for lo in sorted(c for c in los if c.startswith(t+".")):
            tl["los"].append({"code":lo,"text":los[lo],"eks":[{"code":e,"text":eks[e]} for e in sorted(eks, key=lambda x:(x[:-len(x.split('.')[-1])], int(x.split('.')[-1]))) if e.startswith(lo+".")]})
        unit["topics"].append(tl)
    out["units"].append(unit)
json.dump(out, open("framework.json","w"), indent=1)
print(len(topics),"topics", len(los),"LOs", len(eks),"EKs")
for u in out["units"]:
    for t in u["topics"]: print(t["id"], t["name"], "|", len(t["los"]), "LO", sum(len(l["eks"]) for l in t["los"]), "EK")
