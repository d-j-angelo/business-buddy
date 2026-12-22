# Publishing Business Buddy (one-time setup, then automatic)

Teachers' copies load the app from the `ap-business-buddy` npm package. Once this is set up, pushing a change to `app/` on GitHub publishes it, and every copy updates within a few minutes. Nobody runs npm by hand.

## 1. GitHub repository (about 5 minutes)

1. On github.com, create a new **public** repository (for example `business-buddy`). Leave it empty: no README, license, or .gitignore.
2. Tell Claude the repository's URL. Claude adds it as this folder's remote and pushes only when you say so.
   - The commit history names its author. If you'd rather it show your GitHub username, tell Claude before the first push.

## 2. npm account (about 10 minutes)

1. Create a free account at npmjs.com and turn on two-factor authentication, which npm requires for publishing.
2. **For the first publish only**, make a short-lived key:
   - npmjs.com → your avatar → Access Tokens → Generate New Token → Granular Access Token.
   - Give it read and write permission for packages, the shortest expiration offered, and allow it to publish without a two-factor prompt.
   - Copy the token.
3. On GitHub, open the repository → Settings → Secrets and variables → Actions → New repository secret.
   - Name: `NPM_TOKEN`
   - Value: the token.
4. Push (or, on GitHub, open Actions → Publish Business Buddy → Run workflow). When the run is green, the package exists.

## 3. Switch to trusted publishing (about 3 minutes, no more keys)

1. On npmjs.com, open the `ap-business-buddy` package → Settings → Trusted Publisher → GitHub Actions.
2. Enter your GitHub username, the repository name, and the workflow file name `publish.yml`.
3. Delete the `NPM_TOKEN` secret on GitHub, and delete the token on npmjs.com.

From then on, every push that changes `app/` publishes a new version (1.0.N), then asks jsDelivr to serve it right away. If that last step ever fails, copies still update within about 12 hours.

## Updating the app

- Edit `app/` (with Claude). To try a change in your own copy before publishing, run `python3 build.py`. Claude can then update your own artifact from `build/site`.
- Commit and push. The Action publishes it.
- To check what a copy is running, look at its page source: `<html data-bb-version="1.0.N">`.
