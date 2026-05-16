export const config = { runtime: "edge" };

const LB_API = "https://api.listenbrainz.org/1";

// =============================================================================
// Track metadata
// =============================================================================

// Build the track_metadata object expected by the ListenBrainz API.
// https://listenbrainz.readthedocs.io/en/latest/users/json.html
function buildTrackMetadata(meta) {
  return {
    artist_name: meta.grandparentTitle || "Unknown Artist",
    track_name: meta.title || "Unknown Track",
    release_name: meta.parentTitle,
    additional_info: { media_player: "Plex" },
  };
}

// =============================================================================
// ListenBrainz API helpers
// =============================================================================

// Look up the recording_mbid from the ListenBrainz metadata API.
// This is more reliable than trusting the MBID from Plex.
// No authentication required for this endpoint.
async function lookupRecordingMbid(token, meta) {
  const params = new URLSearchParams({
    recording_name: meta.title || "",
    artist_name: meta.grandparentTitle || "",
  });

  const res = await fetch(`${LB_API}/metadata/lookup/?${params}`, {
    headers: { Authorization: `Token ${token}` },
  });

  if (!res.ok) {
    if (res.status === 404) return null;
    throw new Error(`metadata/lookup failed (${res.status}): ${await res.text()}`);
  }

  const data = await res.json();
  const mbid = data.recording_mbid ?? null;
  console.log(`[LB] metadata lookup → mbid=${mbid}`);
  return mbid;
}

// Submit a completed listen (triggered by media.scrobble).
async function submitListen(token, meta) {
  const trackMeta = buildTrackMetadata(meta);
  console.log(`[LB] submit listen: "${trackMeta.track_name}" by ${trackMeta.artist_name}`);

  const res = await fetch(`${LB_API}/submit-listens`, {
    method: "POST",
    headers: {
      Authorization: `Token ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      listen_type: "single",
      payload: [{ listened_at: Math.floor(Date.now() / 1000), track_metadata: trackMeta }],
    }),
  });

  if (!res.ok) throw new Error(`submit-listens failed (${res.status}): ${await res.text()}`);
  console.log("[LB] listen submitted OK");
}

// Submit love/hate/neutral feedback (triggered by media.rate).
// Looks up the recording_mbid via the metadata API, then posts feedback.
// score: 1 = love, -1 = hate, 0 = neutral (removes existing feedback)
async function submitFeedback(token, meta, score) {
  const mbid = await lookupRecordingMbid(token, meta);
  if (!mbid) {
    console.error("[LB] feedback skipped — could not find recording MBID");
    return;
  }

  console.log(`[LB] submit feedback: mbid=${mbid} score=${score}`);

  const res = await fetch(`${LB_API}/feedback/recording-feedback`, {
    method: "POST",
    headers: {
      Authorization: `Token ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ recording_mbid: mbid, score }),
  });

  if (!res.ok) throw new Error(`feedback failed (${res.status}): ${await res.text()}`);
  console.log("[LB] feedback submitted OK");
}

// =============================================================================
// Rating mapping
// =============================================================================

// Plex uses a 0–10 internal scale regardless of which UI mode is configured:
//   1-star toggle:    off=0, on=10
//   5 stars:          each star ×2  (e.g. ★★★ = 6)
//   5 stars + half:   0.5 steps     (e.g. ★★½ = 5)
//
// We map to ListenBrainz score:
//   0        → 0  (neutral — removes any existing feedback)
//   1 – 4    → -1 (hate)
//   5 – 10   → 1  (love)
function plexRatingToScore(userRating) {
  if (userRating === 0) return 0;
  if (userRating < 5)   return -1;
  return 1;
}

// =============================================================================
// Webhook handler
// =============================================================================

export default async function handler(request) {
  if (request.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  // Token and ignored libraries are encoded in the webhook URL by the homepage.
  const url = new URL(request.url);
  const token = url.searchParams.get("token");
  const ignoreParam = url.searchParams.get("ignore") ?? "";

  if (!token) {
    console.error("[webhook] rejected — missing token");
    return Response.json({ error: "Missing token parameter" }, { status: 400 });
  }

  const ignoredLibraries = ignoreParam
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);

  // Plex POSTs multipart/form-data. The JSON event is in the "payload" field;
  // an optional second part contains a thumbnail JPEG which we discard.
  let payload;
  try {
    const formData = await request.formData();
    const raw = formData.get("payload");
    if (!raw) {
      console.error("[webhook] rejected — no payload field in form data");
      return Response.json({ error: "Missing payload" }, { status: 400 });
    }
    payload = JSON.parse(raw);
  } catch (err) {
    console.error("[webhook] rejected — failed to parse payload:", err);
    return Response.json({ error: "Invalid payload" }, { status: 400 });
  }

  const { event, Metadata: meta } = payload;
  console.log(`[webhook] ${event}: "${meta?.title}" by ${meta?.grandparentTitle} [${meta?.librarySectionTitle}]`);

  // Only process music tracks (librarySectionType "artist" is Plex's music library type).
  if (meta?.librarySectionType !== "artist" || meta?.type !== "track") {
    console.log("[webhook] skipped — not a music track");
    return Response.json({ ok: true, skipped: "not a music track" });
  }

  // Skip libraries the user opted out of.
  if (ignoredLibraries.includes((meta.librarySectionTitle ?? "").toLowerCase())) {
    console.log(`[webhook] skipped — library "${meta.librarySectionTitle}" is ignored`);
    return Response.json({ ok: true, skipped: "ignored library" });
  }

  try {
    if (event === "media.scrobble") {
      await submitListen(token, meta);
    } else if (event === "media.rate") {
      const score = plexRatingToScore(meta.userRating ?? 0);
      console.log(`[webhook] rating ${meta.userRating ?? 0} → score ${score}`);
      await submitFeedback(token, meta, score);
    } else {
      console.log(`[webhook] ${event} — ignored`);
    }
  } catch (err) {
    console.error("[webhook] error:", err);
    return Response.json({ error: String(err) }, { status: 502 });
  }

  return Response.json({ ok: true, event });
}
