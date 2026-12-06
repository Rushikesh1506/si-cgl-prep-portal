/* audio-teacher.js — AUDIO-002 player data/progress layer.
   Reads AUDIO-001's lesson definition + script from Context/content only.
   No audio file is invented here: AudioLessonDefinition.audio stays exactly
   what is on disk. completedListens/lastPositionSeconds are informational
   per-learner state only — nothing here writes si_notes_done_v2, unlock
   state, or chapter/section completion. */
"use strict";

window.AudioTeacher = (function () {
  const NS = "orbit_audio";

  /* One entry per shipped prototype lesson. AUDIO-002's scope is exactly
     one lesson (Constitution Making & Preamble, section 1) — this map is
     intentionally not auto-discovered from the registry. */
  const LESSONS = {
    "const-framing:const-framing-s01": {
      folder: "Context/content/audio-teacher-prototype",
      definitionFile: "lesson-01-definition.json",
      scriptFile: "lesson-01-script.json",
      /* AUDIO-002 follow-up: one real ~47s English+Telugu TTS sample
         (segments 1, 2, 7 of the real script, via Sarvam Bulbul v3),
         generated to test voice quality before any full-lesson spend.
         This is NOT the full lesson — audio.en-IN above stays null. */
      sampleFile: "audio/lesson-01-sample-en-te.wav",
    },
  };

  function forSection(chapterId, sectionId) {
    return LESSONS[chapterId + ":" + sectionId] || null;
  }

  function fetchJson(path) {
    return fetch(path, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }

  /* HEAD-check the actual audio file instead of trusting the JSON path
     string alone — a stale/typo'd path must not look like working audio. */
  function fileExists(path) {
    if (!path) return Promise.resolve(false);
    return fetch(path, { method: "HEAD", cache: "no-store" }).then((r) => r.ok).catch(() => false);
  }

  function load(chapterId, sectionId) {
    const entry = forSection(chapterId, sectionId);
    if (!entry) return Promise.resolve(null);
    const base = entry.folder + "/";
    return Promise.all([
      fetchJson(base + entry.definitionFile),
      fetchJson(base + entry.scriptFile),
    ]).then(([definition, script]) => {
      if (!definition || !script) return null;
      const audioPath = definition.audio && definition.audio["en-IN"];
      const samplePath = entry.sampleFile || null;
      return Promise.all([
        fileExists(audioPath ? base + audioPath : null),
        fileExists(samplePath ? base + samplePath : null),
      ]).then(([exists, sampleExists]) => ({
        definition,
        script,
        audioUrl: exists ? base + audioPath : null,
        sampleUrl: sampleExists ? base + samplePath : null,
      }));
    });
  }

  function session() { return (window.Supa && Supa.session) ? Supa.session() : jget("si_session", null); }
  function learnerId() { const s = session(); return (s && s.id) ? String(s.id) : "anon"; }
  function sk(lessonId) { return NS + "::" + learnerId() + "::" + lessonId; }

  function jget(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function jset(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage unavailable — progress just won't persist */ } }

  function progressGet(lessonId) {
    return jget(sk(lessonId), {
      downloadStatus: "NOT_DOWNLOADED",
      lastPositionSeconds: 0,
      playbackSpeed: 1.0,
      completedListens: 0,
      lastListenedAt: null,
    });
  }
  function progressSet(lessonId, p) { jset(sk(lessonId), p); }

  return { forSection, load, progressGet, progressSet };
})();
