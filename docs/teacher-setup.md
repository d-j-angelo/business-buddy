# Setting up Business Buddy for a teacher

About 10 minutes per teacher, on their computer, signed in to their own claude.ai account. This works on Windows, Chromebook, or Mac.

## Before you start (once, for everyone)

- The app's package must be published (see `publishing.md`).
- In Google Drive, make a folder named **Business Buddy**, then Share it with each teacher as an **Editor**.

## On the teacher's computer

### 1. Connect Google Drive

In claude.ai, open Settings → Connectors and connect **Google Drive** with the teacher's school Google account.

### 2. Create their copy of Business Buddy

Start a new chat in claude.ai and paste the message below, all of it:

````
Please create a new artifact page titled "Business Buddy" for me. Use exactly the HTML below as the whole page, without changing anything.
Give the page these capabilities:
- db (default settings)
- sample, with images allowed
- user, with the profile scope
- downloads
- mcp, for my Google Drive connector, with the tools search_files, create_file, download_file_content, and trash_file

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Business Buddy</title>
<meta name="claude:search" content="Business Buddy is a question and materials workshop for teachers of AP Business with Personal Finance: AP-style multiple-choice and free-response questions written with Claude, a question bank shared with colleagues through Google Drive, imports from old tests, paper assessments with answer keys as Word files, and project worksheets.">
</head>
<body>
<p id="bbBoot" style="font:16px system-ui,sans-serif;margin:40px">Loading Business Buddy…</p>
<script src="https://cdn.jsdelivr.net/npm/ap-business-buddy@1/dist/boot.js" onerror="document.getElementById('bbBoot').textContent='Business Buddy couldn’t load. Check your internet connection and reload the page.'"></script>
</body>
</html>
```
````

### 3. Open it and turn on sharing

1. Open the new Business Buddy artifact. Bookmark it, or pin it in claude.ai.
2. Go to the **Course** tab. Under "Share with colleagues", choose the **Business Buddy** folder, and choose **Allow** when Claude asks about Google Drive.
3. Wait for "Last synced today at …". Colleagues' questions appear in the Bank, and colleagues are listed by name under the button.

## Everyday use

The teacher just opens Business Buddy. It syncs when it opens, about a minute after they save something, and every few minutes while it's open. The header shows "Synced 10:41"; select it to see details.

## If something goes wrong

| What the app says | What to do |
| --- | --- |
| Google Drive isn’t connected | claude.ai Settings → Connectors → connect Google Drive, then **Sync now** |
| Google Drive needs to be reconnected | Same place: reconnect it, then **Sync now** |
| Business Buddy needs your permission to use Google Drive | Select **Sync now** and choose **Allow** |
| No folder named “Business Buddy” found | Check the folder is shared with this teacher, then **Refresh the list** |
| Business Buddy couldn’t load | Check the internet connection and reload. If it persists, check that the package is published |

The Drive folder holds one bank file per teacher (sometimes split into parts). Each sync makes a new file and moves the previous one to the trash, so the Drive trash fills with old bank files. That's expected, and Drive empties its trash after 30 days.
