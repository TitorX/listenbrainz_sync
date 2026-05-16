<p align="center">
  <img src="public/icon.svg" alt="ListenBrainz Sync" width="96" height="96" />
</p>

<h1 align="center">ListenBrainz Sync</h1>

<p align="center">
  A lightweight Vercel webhook that bridges <strong>Plex Media Server</strong> and <strong>ListenBrainz</strong>.<br/>
  Scrobble your music and sync ratings automatically — no background daemon, no paid tier required.
</p>

<p align="center">
  <a href="https://vercel.com/new/clone?repository-url=https://github.com/TitorX/listenbrainz_sync">
    <img src="https://vercel.com/button" alt="Deploy with Vercel" />
  </a>
</p>

---

## How it works

1. **Deploy** this project to Vercel (one click above).
2. **Open** the hosted page and enter your [ListenBrainz user token](https://listenbrainz.org/settings/).
3. **Copy** the generated webhook URL and paste it into your [Plex Webhook settings](https://app.plex.tv/desktop#!/settings/webhooks).
4. Done — every song you play in Plex is now recorded on ListenBrainz.

No environment variables to configure. Your token is encoded directly in the webhook URL.

---

## Events handled

| Plex event | What happens |
|---|---|
| `media.scrobble` | Submits a completed listen (fired when a track plays past 90%) |
| `media.rate` | Submits love / hate / neutral feedback, looked up by MusicBrainz recording ID |

Non-music library items (podcasts, audiobooks, etc.) are silently skipped. You can also exclude specific Plex library names from the configuration page.

### Rating mapping

Plex uses a 0–10 internal scale regardless of the star-mode you have configured:

| Plex rating | ListenBrainz feedback |
|---|---|
| 0 | Neutral (removes existing feedback) |
| 1 – 4 | Hate |
| 5 – 10 | Love |

> **Note:** Rating sync requires MusicBrainz metadata to be matched in your Plex library. The MBID is resolved via the ListenBrainz metadata lookup API.

---

## Stack

- **Runtime:** [Vercel Edge Functions](https://vercel.com/docs/functions/edge-functions) (Node.js-compatible, globally distributed)
- **API:** [ListenBrainz JSON API](https://listenbrainz.readthedocs.io/en/latest/users/json.html)
- **Frontend:** Plain HTML/CSS/JS — no framework, no build step
