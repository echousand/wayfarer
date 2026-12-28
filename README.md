# Little Legs Travel

Our family's trip organizer: a free web app that installs to the iPhone Home Screen and works offline.

- Trips with a door-to-door, day-by-day timeline in local time
- Rough dates while planning ("June 2027, about 10 days"), planned by Day 1, Day 2… until the dates are set
- "Now and Next" screen during a trip
- Tap a stop to see it read-only first, with directions, notes and an Edit button
- Notes on each stop, plus general notes for the whole trip
- Import plans and bookings from ChatGPT, Claude or Gemini: JSON or plain text, pasted or opened from a file. You review everything before it's added (with undo)
- Packing lists with a section for each person and one for the whole family; family templates you can apply to a trip, update, and pull new items from. Template items can be for everyone, one person, or the whole family. Template items can be renamed, given to someone else, and dragged into order
- Directions in the right map app per country (Google Maps in the US and most places, Apple Maps in mainland China, Naver in South Korea) and "Show to driver" cards
- Pastel themes, light and dark mode
- **Family sharing**: sign in with Google, everyone sees the same trips, each person is an Owner, Editor or Viewer, and every change shows who made it

No build step: plain HTML, CSS and JavaScript. To try it locally run `python3 -m http.server` in this folder and open http://localhost:8000.

## Turn on family sharing

Family sharing uses Firebase (Google's free app backend) for Google sign-in and the shared database. Without it, the app still works on one phone. Setting it up takes about 15 minutes, once.

1. Go to https://console.firebase.google.com, click **Create a project**, and name it, for example `little-legs-travel`. You can turn off Google Analytics.
2. **Authentication** > **Get started** > **Sign-in method** > **Google** > Enable > Save.
3. **Firestore Database** > **Create database** > pick a location near you > **Start in production mode**.
4. **Project settings** (gear icon) > **Your apps** > the **</>** (Web) button. Name it `Little Legs Travel`, tick **Also set up Firebase Hosting**, and register. Copy the `firebaseConfig` it shows.
5. Paste that config into `js/cloud-config.js`, replacing `export const firebaseConfig = null;`. Set `authDomain` to your Hosting address (`<project-id>.web.app`) so sign-in works from the Home Screen app on iPhone.
6. On a computer with Node.js, from this folder:
   ```
   npm install -g firebase-tools
   firebase login
   firebase use --add          # pick your project
   firebase deploy             # publishes the app and the security rules
   ```
7. Make your family. The app never does this by itself, so that strangers can't. In the Firebase console, open **Firestore Database** > **Start collection**, name it `families`, use **Auto-ID**, and add these fields:

   | Field | Type | Value |
   |---|---|---|
   | `name` | string | Our family |
   | `inviteEmails` | array | your Google email, in lowercase |
   | `invites` | map | one entry: your Google email in lowercase = `owner` (string) |
   | `memberUids` | array | empty |
   | `roles` | map | empty |
   | `members` | map | empty |
8. Open `https://<project-id>.web.app` on your phone, sign in with Google, and add it to the Home Screen. Your trips on that phone move into your family space.
9. In **Settings > Family**, invite each person by their Google email and choose **Can edit** or **View only**. Send them the app link; they join as soon as they sign in.

The rules in `firestore.rules` make sure only family members can see the trips, only owners and editors can change them, and only owners can delete trips or manage people.

### Private by default

- Signed-out visitors see only a login screen. A Google account that isn't in the family, or invited to it, sees "Access denied".
- `firestore.rules` is the real lock: it refuses everyone else's reads and writes, and nobody can start a second family.
- A phone that is already signed in still opens its saved trips offline.
- Search engines are told not to list the site (`noindex`). Don't add a `robots.txt` that blocks them, because then they never see that request.

### Roles

| | Owner | Can edit | View only |
|---|---|---|---|
| See all trips, notes, packing | ✓ | ✓ | ✓ |
| Add and edit trips, stops, notes, packing, templates | ✓ | ✓ | |
| Delete trips | ✓ | | |
| Invite people, change roles, remove people | ✓ | | |

### Testing family sharing locally

With the Firebase emulators running (`firebase emulators:start --only auth,firestore`), open the app, run `localStorage.setItem('wayfarer.emulator', '1')` in the browser console and reload. Then `wayfarer.cloud.testSignIn('Sam', 'sam@example.com')` signs in as a made-up Google account. Make the family first (step 7), in the emulator's database.
