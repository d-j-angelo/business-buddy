import re, json
txt = open("ced.txt").read()
pages = {}
for m in re.finditer(r"=====PAGE (\d+)=====\n(.*?)(?=\n=====PAGE |\Z)", txt, re.S):
    pages[int(m.group(1))] = m.group(2)
def clean(s):
    out=[]
    for l in s.split("\n"):
        t=l.strip()
        if not t or "return to Contents" in t or re.fullmatch(r"\d{1,3}", t) or t.startswith("Creative Commons license"): continue
        out.append(t)
    s="\n".join(out)
    s=s.replace("ANAL YSIS","ANALYSIS").replace("MONTHL Y","MONTHLY").replace("REPA YMENT","REPAYMENT").replace("INTENTIONALL Y","INTENTIONALLY")
    return s
def rng(a,b): return "\n\n".join(f"[CED p. {p-9}]\n"+clean(pages[p]) for p in range(a,b+1) if p in pages)
P=[("canvas","Business Canvas Project",[
 ("canvas-overview","Overview, deliverables, and the canvas",153,159),
 ("canvas-u1","Unit 1 tasks",160,168),
 ("canvas-u2","Unit 2 tasks",169,176),
 ("canvas-u3","Unit 3 tasks",177,180),
 ("canvas-u4","Unit 4 tasks",181,187),
 ("canvas-rubric","FAQ, teacher supports, and rubric",188,192)]),
 ("advisor","Financial Advisor Project",[
 ("advisor-overview","Overview and topics",199,202),
 ("advisor-t1","Task 1: Identify financial goals",203,204),
 ("advisor-t2","Task 2: Analyze income and spending",205,206),
 ("advisor-t3","Task 3: Evaluate insurance and risk",207,208),
 ("advisor-t4","Task 4: Investment, saving, and giving",209,210),
 ("advisor-event","Culminating event and teacher supports",211,215),
 ("advisor-davis","Davis family case file",216,219),
 ("advisor-assign","Student assignments (Budget Planning Document)",220,233),
 ("advisor-plan","Comprehensive Financial Plan template",234,242),
 ("advisor-rubric","Rubric",243,245)])]
projects=[{"id":pid,"name":name,"sections":[{"id":i,"title":t,"pages":f"{a-9}–{b-9}","text":rng(a,b)} for i,t,a,b in secs]} for pid,name,secs in P]
json.dump(projects, open("../app/data/projects.json","w"), ensure_ascii=False)
fw=json.load(open("framework.json"))
fw["skills"]=[["1.A","Describe business and personal finance concepts, principles, and strategies."],["1.B","Interpret quantitative and qualitative business and personal financial data, performing calculations as appropriate."],["1.C","Using business and personal finance concepts and principles, explain how and why businesses and individuals pursue specific goals, strategies, and actions."],["2.A","Identify a market opportunity (e.g., a customer problem, need, or want) and develop a product idea to address it."],["2.B","Formulate and test business hypotheses to iterate and improve on a product idea."],["2.C","Explain the desirability, viability, and/or feasibility of a product idea."],["3.A","Describe internal, market, and external factors that affect a business or individual, and explain how and why they create opportunities and/or problems."],["3.B","Explain how potential courses of action could capitalize on an opportunity or solve a problem for a business or individual."],["3.C","Establish decision-making criteria and use them to systematically evaluate different courses of action a business or individual may take."],["3.D","Recommend a decisive course of action for a business or individual, and support the recommendation with persuasive reasoning and evidence."],["4.A","Present business and personal financial data in accurate, precise, and accessible formats targeted for a specific audience and purpose."],["4.B","Create authentic business communications (e.g., surveys, business canvases, and pitches) targeted for a specific audience and purpose."]]
fw["units"][2]["name"]="Part 1: Personal Saving and Borrowing · Part 2: Business Finance and Accounting"
fw["weights"]={"1":"20–30%","2":"20–30%","3":"25–35%","4":"15–20%","5":"Not on the AP Exam"}
fw["style"]=rng(251,257).replace("[CED p.","\n[CED p.")
fw["style_key"]="Answer key: 1 C, 2 B, 3 B, 4 C, 5 C, 6 D, 7 D, 8 D, 9 C, 10 D, 11 C, 12 B, 13 B, 14 A, 15 C, 16 C. (Figures in these samples were images and are not included.)"
json.dump(fw, open("../app/data/framework.json","w"), ensure_ascii=False)
print({p["id"]:[len(s["text"]) for s in p["sections"]] for p in projects}, len(fw["style"]))

# --- FRQ style material (added 2026-12-22) ---
fw=json.load(open("../app/data/framework.json"))
fw["frq_verbs"]=rng(250,250)
fw["frq_q2"]=rng(278,279)
fw["frq_q3"]=rng(280,282)
json.dump(fw, open("../app/data/framework.json","w"), ensure_ascii=False)
print("frq", len(fw["frq_verbs"]), len(fw["frq_q2"]), len(fw["frq_q3"]))
fw=json.load(open("../app/data/framework.json"))
fw["frq_q4"]=rng(283,293)
json.dump(fw, open("../app/data/framework.json","w"), ensure_ascii=False)
