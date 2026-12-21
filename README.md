# Business Buddy

A Claude artifact web app for the AP Business with Personal Finance teachers: Write (Claude drafts AP-style MCQ sets), Bank (shared), Import (old tests → bank), Assessments (paper tests → Word with answer key), Projects (CED projects or uploaded ones → guided worksheets or new project ideas), Course (coverage by CED topic, backup, restore).

- Live app: https://claude.ai/artifact/E3X9491P2yw4Z9yauJ1d4H (owner: David Angelo; share with the teachers as Editors from the Share menu)
- `app/` is what gets served: `index.html`, `app.js`, `data/framework.json` (CED units, topics, LOs, EKs, skills, sample MCQs), `data/projects.json` (Business Canvas + Financial Advisor project guide sections).
- `ced/` rebuilds the data from the CED PDF: `parse_ced.py` (→ framework.json) and `build_data.py` (→ app/data). ced.txt is the PDF's extracted text.
- Shared data lives in the artifact's database (collections: questions, sets, assessments, worksheets), not in this folder. Course → Download backup saves a JSON copy.
- Claude calls run on each teacher's own Claude plan; nothing about students is stored.
- Capabilities declared: db, sample (images, for scanned tests), user (profile names), downloads.
