# Focused Writing

A quiet page for daily writing. It tracks the time you spend writing without leaving the page and the words you type each day, compares them with the goals you set, and shows your progress over time.

The app is a static site on GitHub Pages. Firebase handles Google sign-in and stores your writing in Firestore.

## How things are counted

- **Time** starts with your first keystroke. It stops as soon as you switch tab, window or view, and pauses after two minutes without typing. You can change the two minutes under Documents.
- **Longest stretch** is the most writing time in one go without leaving the page.
- **Finish session** stops the clock and shows the time and words since you began or last finished. Everything is saved whether or not you use it. After a break of more than four hours, a new session begins by itself.
- **Words** are the words you type. Pasted text does not count. Deleting text does not lower the count, and fixing a typo does not count the word twice.
- **Days** run from midnight to midnight in your own time zone. A day counts as met when you reach both goals. Set a goal to 0 to leave it out.

## Projects and exporting

Group documents into projects under **Documents**. Open a document's options to move it to another project or change its place in the list. **Export to Word** on a project puts all its documents, in the listed order, into one Word file, each starting on a new page. Documents in the trash are left out. Deleting a project keeps its documents.

Time and words are recorded for each document and count toward the project it is in. **Progress** compares your projects and can show one project on its own. Moving a document takes its time and words along.

## Connect Firebase

The app is set up for the Firebase project `write-77311`. These are the steps to connect it, or a different project. With an empty `apiKey`, the app keeps everything in the browser you use.

1. In the [Firebase console](https://console.firebase.google.com), create a project. You can turn Google Analytics off.
2. On the project overview page, choose the web icon (`</>`), register an app with any nickname, and copy the `firebaseConfig` values into `src/firebase-config.js`.
3. Open **Authentication**, get started, and turn on **Google** as a sign-in method.
4. In the **Authentication** settings, under **Authorized domains**, add `curbyalexander-lang.github.io`.
5. Open **Firestore Database** and create a database in production mode.
6. In its **Rules** tab, replace everything with the contents of `firestore.rules` and publish.

The config values identify the project and are safe in a public repository. The rules are what protect your writing: each person can reach only their own.

Anyone with a Google account could sign in and keep their own writing in your Firebase project. To keep the project to yourself, sign in once, copy your User UID from **Authentication > Users**, and add `&& uid == 'YOUR_UID'` to the condition in the rules.

## Work on the app

```sh
npm install
npm run dev            # open the app locally
npm test               # counting, clock and streak logic
npm run test:browser   # the app in Chrome, stored locally
npm run test:firebase  # sign-in, syncing and rules, in the Firebase emulators (needs Java)
```

Every push to `main` is tested and deployed by `.github/workflows/deploy.yml`.
