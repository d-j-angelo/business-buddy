# Business Buddy

A question and materials workshop for teachers of AP Business with Personal Finance. It runs as a Claude artifact on claude.ai, and every Claude feature in it runs on the signed-in teacher's own Claude plan. It stores no student data.

- **Write:** Claude drafts AP-style multiple-choice sets and free-response questions (Q2, Q3, Q4) with scoring guidelines, tagged to the CED.
- **Bank:** every saved question, shared with colleagues through a Google Drive folder.
- **Import:** turns old tests (PDF, Word, text) into bank questions.
- **Assessments:** paper tests as Word files, with answer keys and scoring guidelines.
- **Projects:** worksheets and project ideas from CED projects or your own, kept in a Library.
- **Course:** coverage by CED topic, sharing setup, backup, and restore.

## How it is delivered

Each teacher owns a copy of the app on claude.ai. That copy is a tiny page (`shell/index.html`) that loads the app from the `ap-business-buddy` npm package through jsDelivr (`ap-business-buddy@1`). Pushing a change to `app/` on `main` runs `.github/workflows/publish.yml`, which builds and publishes a new package version and refreshes jsDelivr, so every copy picks it up.

Each copy keeps its own bank in its artifact database. `app/sync.js` keeps the banks in step: through the teacher's own Google Drive connector, each copy saves its bank as compressed files in a shared folder and merges its colleagues' newest files with `app/merge.js` (newest edit wins; deletions carry over).

A copy's page must declare these capabilities: `db`, `sample` (with images), `user` (profile), `downloads`, and `mcp` with Google Drive's `search_files`, `create_file`, `download_file_content`, and `trash_file`.

## Layout

- `app/`: the app's source (`index.html`, `app.js`, `charts.js`, `merge.js`, `sync.js`, `data/*.json`).
- `boot.js`: the loader every copy runs; it draws the page and loads the rest from the same package version.
- `build.py`: builds `build/pkg` (the npm package) and `build/site` (a copy that loads its files from the artifact itself, for testing before publishing).
- `shell/index.html`: the page each teacher's copy holds.
- `ced/`: scripts that rebuild `app/data` from the College Board CED PDF. Course content in `app/data` comes from the AP Business with Personal Finance Course and Exam Description, published by College Board.
- `docs/`: setup steps for teachers and for publishing.
