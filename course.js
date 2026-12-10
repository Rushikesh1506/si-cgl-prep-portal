/* course.js — ORBIT course player (FE-001B).
   Hash-routed SPA. Student-facing teaching comes only from Context/content.
   Prototype progress is learner-scoped and does NOT write
   si_notes_done_v2 (canonical completion stays with notes.js / unlock_engine). */
"use strict";

(function () {
  const app = document.getElementById("app");
  const CD = window.CourseData;
  const CA = window.CourseAcademy;
  const NS = "orbit_fe001b";
  /* Canonical notes completion (`si_notes_done_v2`) is never written from this player. */

  const jget = (k, f) => { try { return JSON.parse(localStorage.getItem(k)) ?? f; } catch (e) { return f; } };
  const jset = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } };

  function session() { return (window.Supa && Supa.session) ? Supa.session() : jget("si_session", null); }
  function who() { const s = session(); return s ? s.name : "Student"; }
  function learnerId() { const s = session(); return (s && s.id) ? String(s.id) : "anon"; }
  function sk(name) { return NS + "::" + learnerId() + "::" + name; }

  function prefsGet() { return jget(sk("prefs"), { size: "md", reduceMotion: false, showTelugu: true }); }
  function prefsSet(p) { jset(sk("prefs"), p); applyPrefs(); }

  function savePos(chapterId, step, sectionId) { jset(sk("pos"), { chapterId, step, sectionId: sectionId || null, at: Date.now() }); }
  function getPos() { return jget(sk("pos"), null); }

  /* Layered local progress — never si_notes_done_v2, never unlock_engine. */
  function progressGet() {
    return jget(sk("progress"), { viewed: {}, understood: {}, practice: {} });
  }
  function progressSet(p) { jset(sk("progress"), p); }
  function markViewed(sectionId, hash) {
    const p = progressGet();
    p.viewed[sectionId] = { at: Date.now(), hash: hash || null };
    progressSet(p);
  }
  function markUnderstood(sectionId, hash, val) {
    const p = progressGet();
    if (val) p.understood[sectionId] = { at: Date.now(), hash: hash || null };
    else delete p.understood[sectionId];
    progressSet(p);
    cloud([{ key: "orbit:u:" + sectionId, done: !!val }]);
  }
  function isUnderstood(sectionId) { return !!progressGet().understood[sectionId]; }
  function savePracticeAnswer(ref, chosen, correct) {
    const p = progressGet();
    p.practice[ref] = { chosen, correct: !!correct, at: Date.now() };
    progressSet(p);
    cloud([{ key: "orbit:q:" + ref, done: !!correct }]);
  }
  function practiceRecord(ref) { return progressGet().practice[ref] || null; }

  /* FE-002 Final Correction #3: a real, explicit "finish" action that snapshots
     full per-question answer detail into permanent attempt history. This is the
     ONLY function allowed to write to sk("attempts") — screens that merely
     render/view results must never call this themselves, so opening the Results
     page can't create or duplicate an attempt as a side effect of rendering. */
  function practiceFp(ch, answered) {
    return ch.id + ":" + answered.map((q) => q.ref + "=" + (practiceRecord(q.ref) || {}).chosen).join("|");
  }
  function finishPracticeAttempt(ch) {
    const pool = ch.getPractice ? ch.getPractice() : [];
    const answered = pool.filter((q) => practiceRecord(q.ref));
    if (!answered.length) return null;
    const correct = answered.filter((q) => practiceRecord(q.ref).correct);
    const fp = practiceFp(ch, answered);
    const attempts = jget(sk("attempts"), []);
    if (attempts[0] && attempts[0].fp === fp) return attempts[0]; /* identical answers already recorded — no duplicate */
    const record = {
      chapterId: ch.id,
      at: Date.now(),
      n: answered.length,
      correct: correct.length,
      fp,
      /* Full per-question answer detail, preserved per attempt (not just the score). */
      answers: answered.map((q) => {
        const r = practiceRecord(q.ref);
        return { ref: q.ref, chosen: r.chosen, correct: !!r.correct, at: r.at };
      }),
    };
    attempts.unshift(record);
    jset(sk("attempts"), attempts.slice(0, 200));
    return record;
  }

  /* FE-003: read-only view of one chapter's finished attempts (never writes). */
  function chapterAttempts(chapterId) {
    return jget(sk("attempts"), []).filter((a) => a && a.chapterId === chapterId);
  }
  /* FE-003: explicit learner action only. Archives the current answers as a
     finished attempt (no-op if identical answers are already recorded), then
     clears the working answers. Earlier attempts in sk("attempts") are kept. */
  function startNewPracticeAttempt(ch) {
    finishPracticeAttempt(ch);
    const p = progressGet();
    (ch.getPractice ? ch.getPractice() : []).forEach((q) => { delete p.practice[q.ref]; });
    progressSet(p);
  }

  function reviewLog() { return jget(sk("review"), []); }
  /* Wrong answers waiting to be redone. Each entry keeps how many times the
     question was missed and the last wrong option, so a repeat mistake stays
     visible instead of being overwritten. */
  function logMistake(entry) {
    const all = reviewLog();
    const old = all.find((e) => e.ref === entry.ref);
    const log = all.filter((e) => e.ref !== entry.ref);
    log.unshift(Object.assign({}, entry, { times: ((old && old.times) || 0) + 1, firstAt: (old && old.firstAt) || entry.at }));
    jset(sk("review"), log.slice(0, 1000));
    cloud([{ key: "orbit:m:" + entry.ref, done: true }]);
  }
  /* A correct answer clears the mistake; if it was on the list, count it as fixed. */
  function clearMistake(ref) {
    const all = reviewLog();
    const hit = all.find((e) => e.ref === ref);
    if (!hit) return;
    jset(sk("review"), all.filter((e) => e.ref !== ref));
    const fixed = jget(sk("fixed"), []);
    fixed.unshift({ ref, chapterId: hit.chapterId, times: hit.times || 1, at: Date.now() });
    jset(sk("fixed"), fixed.slice(0, 1000));
    cloud([{ key: "orbit:m:" + ref, done: false }]);
  }
  function fixedLog() { return jget(sk("fixed"), []); }

  /* ---- Family sharing: roles and cloud mirror of course progress ----
     Progress still lives in localStorage first (works offline). Each change is
     also mirrored to Supabase study_progress under "orbit:" keys so parents
     and the monitor can see it on their own phones:
       orbit:u:<unitId>  unit understood (done=false when undone)
       orbit:q:<ref>     latest answer to an MCQ (done = answered correctly)
       orbit:m:<ref>     mistake waiting (done=true) or fixed (done=false)   */
  function role() { const s = session(); return String((s && s.role) || "student").toLowerCase(); }
  function isParent() { return role() === "parent"; }
  function canMonitor() { return /parent|developer|mentor|admin/.test(role()); }
  const FAMILY_STUDENT = "KrishnaChetan";
  function cloud(rows) {
    if (isParent() || !window.Supa || !Supa.saveOrbitRows) return;
    Supa.saveOrbitRows(rows);
  }
  /* One upload of everything already saved on this device; retried until it succeeds. */
  function cloudBackfill() {
    if (isParent() || !window.Supa || !Supa.saveOrbitRows || jget(sk("cloud_v1"), false)) return;
    const p = progressGet();
    const map = new Map();
    Object.keys(p.understood || {}).forEach((id) => map.set("orbit:u:" + id, { key: "orbit:u:" + id, done: true, at: p.understood[id].at }));
    Object.keys(p.practice || {}).forEach((ref) => map.set("orbit:q:" + ref, { key: "orbit:q:" + ref, done: !!p.practice[ref].correct, at: p.practice[ref].at }));
    fixedLog().slice().reverse().forEach((f) => map.set("orbit:m:" + f.ref, { key: "orbit:m:" + f.ref, done: false, at: f.at }));
    reviewLog().forEach((m) => map.set("orbit:m:" + m.ref, { key: "orbit:m:" + m.ref, done: true, at: m.at }));
    const rows = [...map.values()];
    if (!rows.length) { jset(sk("cloud_v1"), true); return; }
    Supa.saveOrbitRows(rows).then((ok) => { if (ok) jset(sk("cloud_v1"), true); });
  }
  /* Redo: clear the stored answer for one question so it can be answered
     again, then open it. The mistake stays listed until answered correctly. */
  function clearPracticeAnswer(ref) {
    const p = progressGet();
    if (p.practice[ref]) { delete p.practice[ref]; progressSet(p); }
  }
  function redoQuestion(chapterId, ref) {
    const r = decodeURIComponent(ref || "");
    if (!chapterId || !r) { location.replace("#/revision-hub"); return; }
    clearPracticeAnswer(r);
    location.replace("#/practice/" + chapterId + "/" + encodeURIComponent(r));
  }

  function flagsGet(chapterId) { return new Set(jget(sk("flags::" + chapterId), [])); }
  function flagsSet(chapterId, set) { jset(sk("flags::" + chapterId), [...set]); }

  /* Student view vs mentor view. Validation detail (hashes, source paths,
     schema/coverage, internal status codes) is kept for mentors and for
     ?debug, and never shown to a student. */
  function isDev() {
    try {
      if (/[?&]debug\b/.test(location.search)) return true;
      const s = session();
      return !!(s && /mentor|admin/i.test(String(s.role || "")));
    } catch (e) { return false; }
  }
  const dev = (html) => (isDev() ? html : "");

  /* One place for every learner-facing label. */
  const COPY = {
    stage: { SCREENING: "Screening", PRELIMS: "Prelims", MAINS: "Mains" },
    notReady: "Lesson coming soon",
  };
  function stageLabel(topic) {
    if (!topic) return "";
    return topic.examStage === "SCREENING" ? "Group 2 · Screening" : "Group 2 · Mains foundation";
  }

  /* Rough reading time for one unit, from its own text. */
  function unitMinutes(sec) {
    if (!sec) return 0;
    const text = [sec.body, sec.te, sec.trap, sec.worked, (sec.rows || []).join(" ")].join(" ").replace(/<[^>]+>/g, " ");
    const words = text.split(/\s+/).filter(Boolean).length;
    return Math.max(3, Math.round(words / 160));
  }
  function chapterMinutes(ch) {
    return ((ch && ch.sections) || []).filter((s) => s && s.id).reduce((n, s) => n + unitMinutes(s), 0);
  }
  function fmtMinutes(m) {
    if (m < 60) return m + " min";
    const hh = Math.floor(m / 60), mm = m % 60;
    return hh + " h" + (mm ? " " + mm + " min" : "");
  }
  /* The one rule for "what's next" in a chapter: the first unit not yet understood. */
  function nextUnitIndex(ch) {
    const secs = ((ch && ch.sections) || []);
    const i = secs.findIndex((s) => s && s.id && !isUnderstood(s.id));
    return i < 0 ? 0 : i;
  }
  function chapterDone(ch) {
    const secs = ((ch && ch.sections) || []).filter((s) => s && s.id);
    return secs.length > 0 && secs.every((s) => isUnderstood(s.id));
  }
  function practiceStats(ch) {
    const pool = (ch && ch.getPractice) ? ch.getPractice() : [];
    const answered = pool.filter((q) => practiceRecord(q.ref));
    const right = answered.filter((q) => practiceRecord(q.ref).correct).length;
    return { total: pool.length, answered: answered.length, right, wrong: answered.length - right };
  }
  function chapterTitle(id) {
    const ch = CD.chapter(id) || CD.chapterList().find((c) => c.id === id);
    return ch ? ch.title : "this chapter";
  }
  function optionLetter(i) { return String.fromCharCode(65 + i); }

  const esc = (t) => String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const h = (strings, ...v) => strings.map((s, i) => s + (v[i] != null ? v[i] : "")).join("");
  /* Worked example: split one long paragraph into Question / statements / options / steps / answer / why-not lines.
     No regex lookbehind (Safari < 16.4). Falls back to one line per sentence when no markers are present. */
  function workedHtml(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (!t) return "";
    const MARK = /(Question:|Options:|Step \d+:|Answer\b|The answer is\b|Why [^:]{1,40}fails?:|Check:)/g;
    const parts = [];
    let last = 0, m, label = "";
    while ((m = MARK.exec(t))) {
      const before = t.slice(last, m.index).trim();
      if (before || label) parts.push({ label, body: before });
      label = m[1].replace(/:$/, "");
      last = m.index + m[1].length;
    }
    parts.push({ label, body: t.slice(last).trim() });
    const real = parts.filter((p) => p.label || p.body);
    if (real.filter((p) => p.label).length < 2) {
      const ls = t.replace(/([.;?])\s+(?=[A-Z(])/g, "$1\n").split("\n").map((s) => s.trim()).filter(Boolean);
      return `<div class="c-wk">${ls.map((s) => `<p class="c-wk-line">${esc(s)}</p>`).join("")}</div>`;
    }
    /* Statements "1. … 2. …" (sequential, so "1, 2 and 3." in an option is left alone) and options "(a) … (d)". */
    const splitSeq = (s, mk) => {
      const out = [];
      let pos = 0, n = 0, cut = [];
      for (;;) {
        const key = mk(n);
        const at = s.indexOf(key, pos);
        if (at < 0) break;
        cut.push(at); pos = at + key.length; n += 1;
      }
      if (cut.length < 2) return [s];
      out.push(s.slice(0, cut[0]).trim());
      cut.forEach((c, i) => out.push(s.slice(c, i + 1 < cut.length ? cut[i + 1] : s.length).trim()));
      return out.filter(Boolean);
    };
    const qLines = (s) => {
      let opt = splitSeq(s, (i) => " (" + "abcd"[i] + ") ");
      if (opt.length < 2) opt = splitSeq(s, (i) => " Option " + "ABCD"[i] + " ");
      const stem = opt.length > 1 ? opt.shift() : s;
      const ROMAN = ["i", "ii", "iii", "iv", "v", "vi"];
      const st = [];
      splitSeq(" " + stem, (i) => " " + (i + 1) + ". ").forEach((line) => {
        splitSeq(" " + line, (i) => " " + "ABCDEF"[i] + ". ").forEach((l2) => {
          splitSeq(" " + l2, (i) => " " + ROMAN[i] + ". ").forEach((l3) => st.push(l3));
        });
      });
      return { stem: st, opts: opt.length > 1 ? opt : [] };
    };
    const html = real.map((p) => {
      const lab = p.label;
      if (lab === "Question" || (!lab && p.body)) {
        const q = qLines(p.body);
        return `<div class="c-wk-q">${lab ? `<b class="c-wk-lab">Question</b>` : ""}${q.stem.map((s) => `<p>${esc(s)}</p>`).join("")}${q.opts.length ? `<ul class="c-wk-opts">${q.opts.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>` : ""}</div>`;
      }
      if (lab === "Options") {
        const items = splitSeq(" " + p.body, (i) => " (" + "abcd"[i] + ") ").filter((o) => /^\(/.test(o));
        return `<div class="c-wk-q"><b class="c-wk-lab">Options</b><ul class="c-wk-opts">${items.map((o) => `<li>${esc(o)}</li>`).join("")}</ul></div>`;
      }
      if (/^Step/.test(lab)) return `<div class="c-wk-step"><b class="c-wk-lab">${esc(lab)}</b><p>${esc(p.body)}</p></div>`;
      if (lab === "Answer" || lab === "The answer is") return `<div class="c-wk-ans"><b class="c-wk-lab">Answer</b><p>${esc(p.body.replace(/^[:\s]+/, ""))}</p></div>`;
      if (/^Why/.test(lab)) {
        const ls = p.body.split(/;\s+/).map((s) => s.trim()).filter(Boolean);
        return `<div class="c-wk-why"><b class="c-wk-lab">${esc(lab)}</b><ul>${ls.map((s) => `<li>${esc(s)}</li>`).join("")}</ul></div>`;
      }
      return `<div class="c-wk-step"><b class="c-wk-lab">${esc(lab)}</b><p>${esc(p.body)}</p></div>`;
    }).join("");
    return `<div class="c-wk">${html}</div>`;
  }
  const byId = (id) => document.getElementById(id);

  const ICON = {
    scales: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M7 21h10M5 7h14M12 7 7 7 4.5 13a3 3 0 0 0 5 0L7 7m5 0 5 0 2.5 6a3 3 0 0 1-5 0L17 7"/></svg>',
    sigma: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5H6l6 7-6 7h12"/></svg>',
    back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
    book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/></svg>',
  };

  function initials(name) {
    const p = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (!p.length) return "—";
    if (p.length > 1) return (p[0][0] + p[1][0]).toUpperCase();
    const caps = p[0].match(/[A-Z]/g);
    return caps && caps.length > 1 ? caps[0] + caps[1] : p[0].slice(0, 2).toUpperCase();
  }

  function netLabel() {
    return navigator.onLine
      ? { cls: "on", text: "Online", title: "Online — progress sync is best-effort. Teaching files load from this site." }
      : { cls: "off", text: "Offline", title: "Offline — local teaching files still load; fonts and Supabase sync will not." };
  }

  function topbar(title, backHref) {
    const n = netLabel();
    return h`
    <header class="c-top">
      <div class="c-top-l">
        ${backHref ? `<a class="c-back" href="${backHref}" aria-label="Back">${ICON.back}</a>` : ""}
        <a class="c-brand" href="#/home"><b>ORBIT</b><span>·</span><small>COURSE</small></a>
        ${title ? `<span class="c-top-title">${esc(title)}</span>` : ""}
      </div>
      <div class="c-top-r">
        ${n.cls === "off" ? `<span class="c-net off" title="You're offline. Lessons already opened still work; progress is saved on this device.">Offline</span>` : ""}
        <a class="c-pref" href="#/prefs" aria-label="Reading settings" title="Reading settings">Aa</a>
        <span class="c-ava" aria-hidden="true">${esc(initials(who()))}</span>
      </div>
    </header>`;
  }

  /* FE-003: one chapter-level navigation shared by every chapter screen.
     Theory lives under Study Material; every original MCQ lives under MCQ
     Practice; authentic PYQs and results each keep their own tab. */
  /* Past-paper questions a student can actually answer (question text + options). */
  function answerablePyqs(ch) {
    return (ch && ch.getPYQs ? ch.getPYQs() : []).filter((p) => !p.walkthroughOnly && p.options && p.options.length);
  }
  /* Study order inside a chapter: Learn → Worked examples → MCQ practice. */
  function studioCount(ch) { return ch && ch.getWorked ? ch.getWorked().length : 0; }
  function chapterTabs(ch, active) {
    if (!ch || !ch.playable) return "";
    const mcqN = ch.getPractice ? ch.getPractice().length : 0;
    const weN = studioCount(ch);
    const tab = { study: "examples", studio: "examples", learn: "learn", mcq: "practice", results: "practice", pyq: "practice", practice: "practice", revise: "revise" }[active] || active;
    const tabs = [
      ["learn", "Learn", "#/chapter/" + ch.id, null],
      ...(weN ? [["examples", "Worked examples", "#/studio/" + ch.id, weN]] : []),
      ["practice", "Practice", "#/practice/" + ch.id, mcqN || null],
      ["revise", "Revise", "#/revise/" + ch.id, null],
    ];
    if (isDev()) tabs.push(["pyq-dev", "PYQ refs (mentor)", "#/pyq/" + ch.id, ch.getPYQs ? ch.getPYQs().length : 0]);
    active = tab;
    return h`
    <nav class="c-tabs" aria-label="Chapter sections">
      <div class="c-tabs-in">
        ${tabs.map((t) => `<a class="c-tab ${t[0] === active ? "active" : ""}" href="${t[2]}"${t[0] === active ? ' aria-current="page"' : ""}>${esc(t[1])}${t[3] != null ? ` <span class="c-tab-n">${t[3]}</span>` : ""}</a>`).join("")}
      </div>
    </nav>`;
  }

  /* Stored explanation for one practice question (shown only after answering). */
  /* Per-option reasons, labelled with the option letter they explain. */
  function explHtml(q, chosen) {
    if (Array.isArray(q.expl) && q.expl.length) {
      return `<ul class="c-why">${q.expl.map((e, ei) => {
        const cls = ei === q.answer ? "ok" : (ei === chosen ? "no" : "");
        return `<li class="${cls}"><b class="c-why-k">${optionLetter(ei)}</b><span>${esc(e)}</span></li>`;
      }).join("")}</ul>`;
    }
    return q.explanation ? `<p>${esc(q.explanation)}</p>` : "";
  }
  /* Link from a question back to the unit that teaches it. */
  function unitLinkHtml(ch, q) {
    if (!ch || q.sec == null || !ch.sections || !ch.sections[q.sec]) return "";
    return `<a class="c-unit-link" href="#/learn/${esc(ch.id)}/${q.sec}">Review Unit ${q.sec + 1}: ${esc(ch.sections[q.sec].title)} →</a>`;
  }

  function chapterProgress(ch) {
    const sections = (ch && ch.playable && Array.isArray(ch.sections)) ? ch.sections.filter((s) => s && s.id) : [];
    const total = sections.length;
    const done = sections.filter((s) => isUnderstood(s.id)).length;
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0, label: "sections understood" };
  }

  function statusBadge(ch) {
    if (!isDev()) return "";
    const academic = ch.academicStatus || "OWNER_REVIEW_REQUIRED";
    const avail = ch.playable ? "PRESENT" : (ch.availability || "INCOMPLETE");
    return h`<span class="c-status ${avail === "PRESENT" ? "present" : "hold"}">${esc(avail)}</span><span class="c-status review">${esc(academic)}</span>`;
  }

  function previewBanner(ch) {
    if (!ch || !isDev()) return "";
    if (ch.academicStatus === "APPROVED") return "";
    return h`<div class="c-preview-banner" role="status">OWNER REVIEW PREVIEW — this chapter is not owner-approved. Academic status: ${esc(ch.academicStatus || "OWNER_REVIEW_REQUIRED")}. Successful JSON load is not approval.</div>`;
  }

  function assetStatus(ch) {
    if (ch.playable && ch.localAssetsComplete) {
      return { ok: true, text: "Teaching JSON, photos and SVGs are local files — not a verified offline pack (fonts/CDN still need network)." };
    }
    return { ok: false, text: "Not verified offline — fonts, Supabase client and some assets load from the network." };
  }

  function academyHelpers() {
    return { chapter: (id) => CD.chapter(id), progressGet, isUnderstood };
  }
  function topicState(t) { return CA ? CA.learnerStatus(t, academyHelpers()) : "NOT_READY"; }
  /* FE-002 Final Correction #2: the underlying state value stays "COMPLETED" (CSS
     class, stats counters, prerequisite checks are unchanged) but every learner-
     facing LABEL must say "sections done", never "completed" — marking every
     teaching section understood is lesson-progress in this player only, and must
     not read as official topic/chapter completion (that stays with unlock_engine.py
     and si_notes_done_v2, neither of which this player writes). */
  function statusLabel(st) {
    if (st === "COMPLETED") return "sections done";
    if (st === "NOT_READY") return "Coming soon";
    if (st === "NOT_STARTED") return "Study";
    if (st === "IN_PROGRESS") return "Continue";
    if (st === "LOCKED") return "Locked";
    return String(st || "").replace(/_/g, " ").toLowerCase();
  }
  function continueHref() {
    const pos = getPos();
    if (pos && pos.chapterId) {
      const ch = CD.chapter(pos.chapterId);
      return "#/learn/" + pos.chapterId + "/" + (ch && ch.playable ? nextUnitIndex(ch) : (pos.step || 0));
    }
    const t = CA && CA.firstEligible(academyHelpers());
    if (t && t.chapterId && t.playable) return "#/chapter/" + t.chapterId;
    return "#/week";
  }
  function continueLabel() {
    const pos = getPos();
    if (pos && pos.chapterId) {
      const ch = CD.chapter(pos.chapterId);
      return { title: ch ? ch.title : "Your last lesson", meta: "Pick up where you left off" };
    }
    const t = CA && CA.firstEligible(academyHelpers());
    if (t) return { title: CA.shortTitle(t), meta: t.playable ? "Your next available lesson" : "Explore the topics planned for this week" };
    return { title: "This week's learning", meta: "Explore the available courses" };
  }
  function syncShell() {
    document.body.classList.toggle("role-parent", isParent());
    document.body.classList.toggle("role-monitor", canMonitor());
    try { document.body.classList.toggle("fam-te-only", localStorage.getItem("orbit_fam_te") === "1"); } catch (e) { /* private mode */ }
    const nameEl = document.getElementById("acName");
    const initEl = document.getElementById("acInitials");
    if (nameEl) nameEl.textContent = who();
    if (initEl) initEl.textContent = initials(who());
    const roleEl = document.getElementById("acRole");
    if (roleEl) roleEl.textContent = isParent() ? "Parent · family view" : (canMonitor() ? "Learner + family monitor" : "Student account");
    const raw = (location.hash || "#/home").replace(/^#\//, "").split("/")[0] || "home";
    const map = { dashboard: "home", home: "home", week: "home", plan: "plan", family: "family", courses: "courses", subject: "courses", chapter: "courses", learn: "courses", studio: "courses", pyq: "practice", practice: "practice", "practice-hub": "practice", "practice-results": "practice", test: "practice", revise: "revision", "revision-hub": "revision", progress: "progress", prefs: "progress" };
    const cur = map[raw] || "home";
    /* Inside a subject or chapter the ORBIT sidebar folds away (desktop); the Menu button brings it back as an overlay. */
    const inContent = ["subject", "chapter", "learn", "studio", "practice", "practice-results", "revise", "pyq", "test"].indexOf(raw) >= 0;
    document.body.classList.toggle("in-content", inContent);
    document.querySelectorAll("#acSide [data-nav]").forEach((a) => {
      if (a.getAttribute("data-nav") === cur) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    try { renderSidePlan(); } catch (e) { console.error("plan sidebar", e); }
  }
  function setNavOpen(open) {
    const btn = document.getElementById("acMenuBtn");
    const side = document.getElementById("acSide");
    const scrim = document.getElementById("acScrim");
    if (side) side.classList.toggle("open", open);
    if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
    if (scrim) scrim.hidden = !open;
    document.body.classList.toggle("nav-open", open);
  }
  function bindShellOnce() {
    if (window.__orbitShellBound) return;
    window.__orbitShellBound = true;
    const btn = document.getElementById("acMenuBtn");
    const side = document.getElementById("acSide");
    const scrim = document.getElementById("acScrim");
    if (btn && side) {
      btn.onclick = () => setNavOpen(!side.classList.contains("open"));
      side.querySelectorAll("a").forEach((a) => a.addEventListener("click", () => setNavOpen(false)));
    }
    if (scrim) scrim.onclick = () => setNavOpen(false);
    window.addEventListener("hashchange", () => setNavOpen(false));
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const outline = document.getElementById("outline");
      const outlineToggle = document.getElementById("olToggle");
      if (side && side.classList.contains("open")) {
        setNavOpen(false);
        if (btn) btn.focus();
      } else if (outline && outline.classList.contains("open")) {
        outline.classList.remove("open");
        if (outlineToggle) {
          outlineToggle.setAttribute("aria-expanded", "false");
          outlineToggle.focus();
        }
      }
    });
    const out = document.getElementById("acSignOut");
    if (out) out.onclick = () => { if (window.Supa) Supa.logout(); location.href = "login.html"; };
  }

  /* ======================================================================
     HOME / THIS WEEK / COURSES (FE-002 · FE-004 course-first redesign)
     ====================================================================== */

  /* FE-004: brand-neutral subject icons, drawn from the Premium Editorial set.
     No academic data is encoded here — only a glyph per subject label. */
  const SUBJECT_ICON = {
    "Polity": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M7 21h10M5 7h14M12 7 7 7 4.5 13a3 3 0 0 0 5 0L7 7m5 0 5 0 2.5 6a3 3 0 0 1-5 0L17 7"/></svg>',
    "History": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18M5 21V8l7-4 7 4v13M9 21v-6h6v6M9 11h.01M15 11h.01"/></svg>',
    "Geography": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.5 3.8 5.7 3.8 9S14.5 18.5 12 21c-2.5-2.5-3.8-5.7-3.8-9S9.5 5.5 12 3Z"/></svg>',
    "Economy": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h16M7 16V9m5 7V5m5 11v-5"/></svg>',
    "Indian Society": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3"/><path d="M15.5 9.5a2.5 2.5 0 1 0-1.5-4.5M3.5 20a5.5 5.5 0 0 1 11 0M15 14.5a5.5 5.5 0 0 1 5.5 5.5"/></svg>',
    "Mental Ability": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a4 4 0 0 0-4 4 3.5 3.5 0 0 0-2 6.3V17a3 3 0 0 0 6 0V3Zm0 0a4 4 0 0 1 4 4 3.5 3.5 0 0 1 2 6.3V17a3 3 0 0 1-6 0"/></svg>',
    "Science & Technology": '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3h6M10 3v6.5L5.5 18a2 2 0 0 0 1.8 3h9.4a2 2 0 0 0 1.8-3L14 9.5V3M8 15h8"/></svg>',
  };
  function subjectIcon(label) { return SUBJECT_ICON[label] || ICON.book; }
  function subjectSlug(label) {
    return String(label || "").toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function subjectBySlug(slug) {
    return (CA ? CA.coursesFromRegistry(CD.chapterList()) : []).find((s) => subjectSlug(s.label) === slug) || null;
  }

  /* Per-chapter learner status, honest about availability. */
  function chapterStatus(ch) {
    if (!ch || !ch.playable) return "NOT_READY";
    const t = CA && CA.topicByChapter(ch.id);
    return t ? topicState(t) : "NOT_STARTED";
  }
  /* Progress roll-up for one subject (sections understood across its ready chapters). */
  function subjectProgress(sub) {
    let total = 0, done = 0, ready = 0;
    (sub.chapters || []).forEach((ch) => {
      if (!ch.playable) return;
      ready++;
      const secs = (ch.sections || []).filter((s) => s && s.id);
      total += secs.length;
      done += secs.filter((s) => isUnderstood(s.id)).length;
    });
    return { ready, chapters: (sub.chapters || []).length, total, done, pct: total ? Math.round((done / total) * 100) : 0 };
  }

  function subjectCard(sub) {
    const p = subjectProgress(sub);
    const soon = p.chapters - p.ready;
    const meta = p.ready
      ? p.ready + " chapter" + (p.ready === 1 ? "" : "s") + (soon ? " · " + soon + " coming soon" : "")
      : "Coming soon";
    const progressLine = p.ready ? (p.total ? p.done + " of " + p.total + " units understood" : "Not started yet") : "";
    return h`
    <a class="c-subj-card ${p.ready ? "" : "soon"}" href="#/subject/${subjectSlug(sub.label)}" aria-label="Open ${esc(sub.label)}">
      <span class="c-subj-ico">${subjectIcon(sub.label)}</span>
      <span class="c-subj-main">
        <b class="c-subj-name">${esc(sub.label)}</b>
        <span class="c-subj-meta">${esc(meta)}</span>
        ${p.ready ? `<span class="c-bar"><span style="width:${p.pct}%"></span></span><span class="c-fine">${esc(progressLine)}</span>` : ""}
      </span>
      <span class="c-subj-go" aria-hidden="true">→</span>
    </a>`;
  }

  /* This week's topics, in packet order, with a plain status for each. */
  function weekTopics() {
    const pkt = CA && CA.ready();
    const out = [];
    ((pkt && pkt.groups) || []).forEach((g) => (g.conceptIds || []).forEach((cid) => {
      const t = CA.topic(cid);
      if (t && !out.some((x) => x.conceptId === t.conceptId)) out.push(Object.assign({ groupId: g.id }, t));
    }));
    return out;
  }
  function topicChip(st) {
    if (st === "COMPLETED") return `<span class="c-chip ok">Done</span>`;
    if (st === "IN_PROGRESS") return `<span class="c-chip now">In progress</span>`;
    if (st === "LOCKED") return `<span class="c-chip mute">Locked</span>`;
    if (st === "NOT_READY") return `<span class="c-chip mute">Coming soon</span>`;
    return `<span class="c-chip">Start</span>`;
  }
  function lockedReason(t) {
    const p = (t.prerequisites || []).map((pid) => CA.topic(pid)).find((x) => x && topicState(x) !== "COMPLETED");
    return p ? "Finish " + CA.shortTitle(p) + " first" : "Locked";
  }
  /* Suggested order only: shown on a topic not yet started whose prerequisite isn't finished. */
  function orderHint(t) {
    if (!t || topicState(t) !== "NOT_STARTED") return "";
    const p = (t.prerequisites || []).map((pid) => CA.topic(pid)).find((x) => x && topicState(x) !== "COMPLETED");
    return p ? "Best after " + CA.shortTitle(p) : "";
  }
  function weekRow(t) {
    const st = topicState(t);
    const href = t.chapterId && st !== "NOT_READY" && st !== "LOCKED" ? "#/chapter/" + t.chapterId : "";
    const tag = href ? "a" : "div";
    const ch = t.chapterId ? CD.chapter(t.chapterId) : null;
    const pr = ch && ch.playable ? chapterProgress(ch) : null;
    const sub = st === "LOCKED" ? lockedReason(t)
      : st === "NOT_READY" ? COPY.notReady
      : (orderHint(t) || (pr && pr.total ? pr.done + " of " + pr.total + " units understood" : t.subjectLabel));
    return h`<${tag} class="c-wk-row ${st}"${href ? ` href="${href}"` : ""}>
      <span class="c-dot ${st === "COMPLETED" ? "done" : (st === "IN_PROGRESS" ? "now" : "")}" aria-hidden="true">${st === "COMPLETED" ? "✓" : ""}</span>
      <span class="c-wk-main"><b>${esc(CA.shortTitle(t))}</b><small>${esc(t.subjectLabel)} · ${esc(sub)}</small></span>
      ${topicChip(st)}
    </${tag}>`;
  }

  /* ---- paired 12-week plan (sidebar + #/plan) ---- */
  const PLAN_START = new Date(2026, 10, 6); /* P01 starts 6 Nov 2026 per the master plan */
  function planWeeks() { return (window.OrbitPlan && OrbitPlan.weeks) || []; }
  /* Which prelims week the calendar says we are in (mains dates depend on the screening date). */
  function calendarWeekId() {
    const d = Math.floor((Date.now() - PLAN_START.getTime()) / 864e5);
    if (d < 0) return null;
    const n = Math.floor(d / 7);
    const w = planWeeks().filter((x) => x.phase === "PRELIMS")[n];
    return w ? w.id : null;
  }
  /* Week 1 progress comes from the published packet; later weeks are not published yet. */
  function planWeekState(w) {
    const open = (OrbitPlan.openIds || []).indexOf(w.id) >= 0;
    if (!open) return { key: "later", label: "Opens later" };
    const topics = weekTopics();
    const done = topics.filter((t) => topicState(t) === "COMPLETED").length;
    if (topics.length && done === topics.length) return { key: "done", label: "Done", done, total: topics.length };
    return { key: "now", label: done + " of " + topics.length + " topics", done, total: topics.length };
  }
  function renderSidePlan() {
    const el = byId("acPlan");
    if (!el || !window.OrbitPlan) return;
    if (isParent()) { el.innerHTML = ""; return; }
    const weeks = planWeeks();
    const cal = calendarWeekId();
    const curHash = (location.hash || "").replace(/^#\//, "").split("/");
    const viewing = curHash[0] === "plan" ? curHash[1] : null;
    const nowW = weeks.find((w) => planWeekState(w).key === "now") || weeks[0];
    const nowIdx = weeks.indexOf(nowW);
    const nowSt = planWeekState(nowW);
    const pct = nowSt.total ? Math.round((nowSt.done / nowSt.total) * 100) : 0;
    const pre = weeks.filter((w) => w.phase === "PRELIMS"), mains = pre;
    const seg = (list) => list.map((w) => `<i class="${planWeekState(w).key}${w.kind === "MOCK" ? " mock" : ""}${viewing === w.id ? " viewing" : ""}"></i>`).join("");
    const row = (w, stage) => {
      const st = planWeekState(w);
      const n = weeks.indexOf(w) + 1;
      const tag = st.key === "now" ? `<em>Now</em>` : st.key === "done" ? `<em class="ok">Done</em>` : (cal === w.id ? `<em class="cal" title="The calendar says you'd be here today">Today</em>` : "");
      const label = stage === "mains" ? (w.mainsId || "Pending pairing") : w.id;
      return `<a class="ac-wk ${st.key}${viewing === w.id ? " viewing" : ""}${w.kind === "MOCK" ? " mock" : ""}" href="#/plan/${w.id}"${viewing === w.id ? ' aria-current="page"' : ""}>
        <span class="ac-wk-dot" aria-hidden="true">${st.key === "done" ? "✓" : n}</span>
        <span class="ac-wk-main">
          <span class="ac-wk-top"><b>${label}</b><small>${esc(w.dates || (w.kind === "MOCK" ? "Mocks" : ""))}</small>${tag}</span>
          <span class="ac-wk-focus">${esc(w.focus)}</span>
        </span>
      </a>`;
    };
    el.innerHTML = h`
      <a class="ac-now" href="#/plan/${nowW.id}">
        <span class="ac-now-k">Week ${nowIdx + 1} of ${weeks.length} · ${nowW.id}</span>
        <b>${esc(nowW.focus)}</b>
        <span class="ac-now-bar"><span style="width:${pct}%"></span></span>
        <small>${nowSt.done || 0} of ${nowSt.total || 0} topics done${nowW.dates ? " · " + esc(nowW.dates) : ""}</small>
      </a>
      <div class="ac-strip" aria-hidden="true">
        <div class="ac-strip-p"><div class="ac-strip-bars">${seg(pre)}</div><small>Prelims · 12</small></div>
        <div class="ac-strip-m"><div class="ac-strip-bars">${seg(mains)}</div><small>Mains · M01–M12 paired</small></div>
      </div>
      <div class="ac-plan-list">
        <p class="ac-plan-ph">Prelims <span>P01–P12</span></p>
        ${pre.map((w) => row(w, "prelims")).join("")}
        <p class="ac-plan-ph">Mains <span>M01–M12 paired with the screening weeks</span></p>
        ${mains.map((w) => row(w, "mains")).join("")}
      </div>
      <a class="ac-plan-all" href="#/plan">Open full plan →</a>`;
    const cur = el.querySelector(".ac-wk.viewing") || el.querySelector(".ac-wk.now");
    const list = el.querySelector(".ac-plan-list");
    const sKey = viewing || "now";
    /* Bring the week being viewed into view, in whichever box scrolls (list on short layouts, sidebar otherwise). */
    const box = (list && list.scrollHeight > list.clientHeight + 2) ? list : byId("acSide");
    if (cur && box && window.__planScrollKey !== sKey) {
      const r = cur.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (r.top < b.top + 40 || r.bottom > b.bottom - 70) box.scrollTop += r.top - b.top - b.height / 3;
      window.__planScrollKey = sKey;
    }
  }

  /* ---- Weekly exams ----------------------------------------------------
     Exam data is deliberately loaded independently of the chapter registry so
     a paper can be checked in the real player before it is publishable. */
  const EXAM_FIXTURE_IDS = { fixture: "Context/content-system/fixtures/exam-screen/" };
  function examStoreKey(id) { return sk("exam::" + id); }
  function examHistoryKey(id) { return sk("exam-history::" + id); }
  function examPath(id) {
    const key = String(id || "").toLowerCase();
    if (EXAM_FIXTURE_IDS[key]) return EXAM_FIXTURE_IDS[key];
    const safe = String(id || "").toLowerCase().replace(/[^a-z0-9-]/g, "");
    return "Context/content/exam-" + safe + "/";
  }
  function examRead(id) { return jget(examStoreKey(id), null) || jget("orbit_exam_state::" + id, null); }
  function examWrite(id, state) { jset(examStoreKey(id), state); jset("orbit_exam_state::" + id, state); }
  function examHistory(id) { return jget(examHistoryKey(id), []); }
  function examWriteHistory(id, list) { jset(examHistoryKey(id), list.slice(0, 20)); }
  function examQuestions(data) { return Array.isArray(data && data.questions) ? data.questions : []; }
  function examSections(meta, qs) {
    if (Array.isArray(meta && meta.sections) && meta.sections.length) return meta.sections;
    const by = {};
    qs.forEach((q, i) => {
      const id = q.section || "A";
      if (!by[id]) by[id] = { id, title: id, from: i + 1, to: i + 1 };
      by[id].to = i + 1;
    });
    return Object.keys(by).map((k) => by[k]);
  }
  async function loadExam(id) {
    const base = examPath(id);
    const [mr, qr] = await Promise.all([fetch(base + "exam.json"), fetch(base + "questions.json")]);
    if (!mr.ok || !qr.ok) throw new Error("This exam is not available yet.");
    const meta = await mr.json(), raw = await qr.json();
    const qs = Array.isArray(raw) ? raw : examQuestions(raw);
    if (!qs.length) throw new Error("This exam has no questions yet.");
    return { id: meta.id || id, meta, qs, sections: examSections(meta, qs) };
  }
  function examQuestionState(state, index) {
    const a = state && state.answers ? state.answers[index] : null;
    const marked = !!(state && state.marked && state.marked[index]);
    const visited = !!(state && state.visited && state.visited[index]);
    return { answered: a != null, marked, visited };
  }
  function examTimeLeft(state) {
    return Math.max(0, Math.ceil(((state && state.endsAt) - Date.now()) / 1000));
  }
  function examTimeLabel(sec) {
    const s = Math.max(0, sec | 0), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return (h ? String(h).padStart(2, "0") + ":" : "") + String(m).padStart(2, "0") + ":" + String(x).padStart(2, "0");
  }
  function examAnswerCounts(qs, state) {
    let answered = 0, marked = 0;
    qs.forEach((q, i) => { const s = examQuestionState(state, i); answered += s.answered ? 1 : 0; marked += s.marked ? 1 : 0; });
    return { answered, marked, skipped: qs.length - answered };
  }
  function examStart(id, data) {
    const old = examRead(id);
    if (old && old.status === "active") return old;
    const minutes = Number(data.meta.minutes || 150);
    const now = Date.now();
    const state = { status: "active", startedAt: now, endsAt: now + minutes * 60000, current: 0, answers: {}, marked: {}, visited: {}, events: [] };
    examWrite(id, state);
    return state;
  }
  function examSubmit(id, data, state, reason) {
    if (!state || state.status !== "active") return state;
    const qs = data.qs, marks = data.meta.marks || { correct: 1, wrong: -1 / 3, skip: 0 };
    let correct = 0, wrong = 0, skipped = 0;
    const rows = [];
    qs.forEach((q, i) => {
      const picked = state.answers[i];
      const answered = picked != null;
      if (!answered) skipped++;
      else if (Number(picked) === Number(q.correctOptionIndex)) correct++;
      else wrong++;
      rows.push({ q_index: i + 1, topic: q.chapterId || q.lessonBlockId || null, trapcat: q.explanation && q.explanation.commonTrap || null, picked: answered ? Number(picked) : null, correct: Number(q.correctOptionIndex), is_correct: answered && Number(picked) === Number(q.correctOptionIndex) });
    });
    const score = correct * Number(marks.correct == null ? 1 : marks.correct) + wrong * Number(marks.wrong == null ? -1 / 3 : marks.wrong);
    const total = qs.length * Number(marks.correct == null ? 1 : marks.correct);
    const completed = Object.assign({}, state, { status: "submitted", submittedAt: Date.now(), submitReason: reason || "manual", correct, wrong, skipped, score, total, rows });
    examWrite(id, completed);
    const hist = examHistory(id); hist.unshift(completed); examWriteHistory(id, hist);
    const attemptNo = hist.length;
    const orbitKey = "orbit:e:" + id + ":" + attemptNo + ":" + Math.round(score * 100);
    if (window.Supa && data.id !== "FIXTURE-EXAM") {
      if (Supa.saveOrbitRows) Supa.saveOrbitRows([{ key: orbitKey, done: true }]);
      if (Supa.saveAttempt) Supa.saveAttempt(id, score, total, total ? score / total : 0, Math.round((completed.submittedAt - completed.startedAt) / 1000)).then((attemptId) => {
        if (attemptId && Supa.saveQuestionAttempts) Supa.saveQuestionAttempts(id, attemptId, rows);
      });
    }
    return completed;
  }
  function examStatusText(id) {
    const hst = examHistory(id);
    if (!hst.length) return "Not taken";
    const best = hst.reduce((a, b) => (a.score > b.score ? a : b));
    return "Best " + formatExamScore(best.score) + " · latest " + formatExamScore(hst[0].score);
  }
  function formatExamScore(n) { return (Math.round(Number(n) * 100) / 100).toFixed(2).replace(/\.00$/, ""); }
  function legacyExamCard(id, title, subtitle) {
    const exists = id === "W01-GT" || id === "W01-MGT" ? false : true;
    const href = exists ? "#/exam/" + id : "#/exam/" + id;
    return `<article class="c-exam-card ${exists ? "" : "coming-soon"}><div><span class="c-exam-kicker">${esc(title)}</span><h3>${esc(subtitle)}</h3><p>150 questions · 150 minutes · −1/3 per wrong answer</p><small>${exists ? examStatusText(id) : "Coming soon"}</small></div><a class="c-btn ${exists ? "gold" : "ghost"}" href="${href}"${exists ? "" : ' aria-disabled="true"'}>${exists ? "Open exam" : "Coming soon"}</a></article>`;
  }
  function examPlanBlock() {
    return `<section class="c-exams-block" aria-labelledby="week-exams-title"><div class="c-sec-head"><h2 id="week-exams-title" class="c-sec">Exams</h2><span class="c-fine">Week 1 assessment</span></div><div class="c-exam-grid">${examCard("W01-GT", "Grand Test", "This week")}${examCard("W01-MGT", "Master Grand Test", "Weeks 1–1")}</div></section>`;
  }
  /* Override the first-pass card helper with a valid, non-linking soon state. */
  function examCard(id, title, subtitle) {
    const exists = id === "fixture";
    const action = exists ? `<a class="c-btn gold" href="#/exam/${id}">Open exam</a>` : `<span class="c-btn ghost" aria-disabled="true">Coming soon</span>`;
    return `<article class="c-exam-card${exists ? "" : " coming-soon"}"><div><span class="c-exam-kicker">${esc(title)}</span><h3>${esc(subtitle)}</h3><p>150 questions · 150 minutes · −1/3 per wrong answer</p><small>${exists ? examStatusText(id) : "Coming soon"}</small></div>${action}</article>`;
  }
  function examPalette(data, state) {
    return `<div class="c-exam-palette" role="group" aria-label="Question palette">${data.qs.map((q, i) => { const s = examQuestionState(state, i); const cls = (s.answered ? " answered" : (s.visited ? "visited" : "")) + (s.marked ? " marked" : ""); return `<button type="button" class="c-exam-palette-btn${cls}" data-exam-go="${i}" aria-label="Question ${i + 1}${s.answered ? ', answered' : s.visited ? ', visited' : ', not visited'}${s.marked ? ', marked' : ''}">${i + 1}</button>`; }).join("")}</div>`;
  }
  function examInstructionScreen(data) {
    const id = data.id;
    app.innerHTML = h`${topbar(data.meta.type === "MGT" ? "Master Grand Test" : "Grand Test", "#/plan/P01")}<main id="stage" class="c-wrap narrow"><p class="c-eyebrow-plain">${esc(id)} · Week 1</p><h1 class="c-h1">${data.meta.type === "MGT" ? "Master Grand Test" : "Grand Test"}</h1><p class="c-lead">A timed, five-section paper. Your answers are saved on this device as you work.</p><section class="c-exam-instructions"><h2 class="c-sec">Before you start</h2><ul><li>${data.meta.questions || data.qs.length} questions · ${data.meta.minutes || 150} minutes · +1 for correct, −1/3 for wrong, 0 for skipped.</li><li>Section E is the Week 1 Mains section; there is no feedback until submission.</li><li>Choose English or Telugu, then use the palette to move directly to any question.</li><li>A refresh resumes an active attempt. The timer continues while the tab is closed.</li></ul><div class="c-exam-lang" role="group" aria-label="Exam language"><button type="button" class="c-page-btn active" data-exam-lang="en">English</button><button type="button" class="c-page-btn" data-exam-lang="te">తెలుగు</button></div><button type="button" class="c-btn gold" id="startExam">Start exam</button></section></main>`;
    byId("startExam").onclick = () => { const s = examStart(id, data); renderExam(data, s); };
    focusStage();
  }
  function renderExam(data, state) {
    if (examTimeLeft(state) <= 0) { state = examSubmit(data.id, data, state, "timeout"); return renderExamResult(data, state); }
    const i = Math.max(0, Math.min(data.qs.length - 1, Number(state.current) || 0)), q = data.qs[i];
    state.current = i; state.visited[i] = true; examWrite(data.id, state);
    const selected = state.answers[i];
    app.innerHTML = h`${topbar(data.id + " · Exam", "#/plan/P01")}<main id="stage" class="c-wrap"><div class="c-exam-head"><div><p class="c-eyebrow-plain">Question ${i + 1} of ${data.qs.length} · ${esc(q.section || "")}</p><h1 class="c-h1">${esc(q.qtype || "Question")}</h1></div><div class="c-exam-clock" aria-live="polite"><span>Time left</span><b id="examClock">${examTimeLabel(examTimeLeft(state))}</b></div></div><div class="c-exam-layout"><section class="c-exam-main"><div class="c-exam-langbar" role="group" aria-label="Question language"><button type="button" class="c-page-btn active" data-exam-lang="en">English</button><button type="button" class="c-page-btn" data-exam-lang="te">తెలుగు</button></div><p class="c-exam-stem" data-exam-text="en">${esc(q.stem)}</p>${q.stemTelugu ? `<p class="c-exam-stem te" data-exam-text="te" hidden>${esc(q.stemTelugu)}</p>` : ""}<fieldset class="c-exam-options"><legend>Select one answer</legend>${(q.options || []).map((op, oi) => `<label class="c-exam-option"><input type="radio" name="exam-answer" value="${oi}"${Number(selected) === oi ? " checked" : ""}/><span><b>${optionLetter(oi)}</b>${esc(op)}</span></label>`).join("")}</fieldset><div class="c-exam-actions"><button type="button" class="c-page-btn ghost" id="examPrev"${i === 0 ? " disabled" : ""}>Previous</button><button type="button" class="c-page-btn ghost" id="examClear">Clear response</button><button type="button" class="c-page-btn" id="examMark">${state.marked[i] ? "Unmark" : "Mark for review"} & Next</button><button type="button" class="c-btn gold" id="examNext">${i === data.qs.length - 1 ? "Save & review" : "Save & Next"}</button></div></section><aside class="c-exam-side"><div class="c-exam-side-top"><b>Questions</b><span>${examAnswerCounts(data.qs, state).answered}/${data.qs.length} answered</span></div>${examPalette(data, state)}<button type="button" class="c-btn" id="examSubmit">Submit exam</button></aside></div></main>`;
    let timer = null;
    const saveChoice = () => { const picked = document.querySelector('input[name="exam-answer"]:checked'); if (picked) state.answers[i] = Number(picked.value); else delete state.answers[i]; state.events.push({ i, at: Date.now(), action: "save" }); examWrite(data.id, state); };
    const go = (n) => { saveChoice(); state.current = Math.max(0, Math.min(data.qs.length - 1, n)); renderExam(data, state); };
    byId("examPrev").onclick = () => go(i - 1);
    byId("examNext").onclick = () => go(i + 1);
    byId("examClear").onclick = () => { delete state.answers[i]; examWrite(data.id, state); renderExam(data, state); };
    byId("examMark").onclick = () => { saveChoice(); state.marked[i] = !state.marked[i]; state.current = Math.min(data.qs.length - 1, i + 1); examWrite(data.id, state); renderExam(data, state); };
    byId("examSubmit").onclick = () => { saveChoice(); renderExamConfirm(data, state); };
    document.querySelectorAll("[data-exam-go]").forEach((b) => { b.onclick = () => go(Number(b.dataset.examGo)); });
    document.querySelectorAll("[data-exam-lang]").forEach((b) => { b.onclick = () => { const te = b.dataset.examLang === "te"; document.querySelectorAll("[data-exam-text]").forEach((x) => { x.hidden = te ? x.dataset.examText !== "te" : x.dataset.examText !== "en"; }); document.querySelectorAll("[data-exam-lang]").forEach((x) => x.classList.toggle("active", x === b)); }; });
    timer = window.setInterval(() => { const left = examTimeLeft(state), clock = byId("examClock"); if (clock) clock.textContent = examTimeLabel(left); if (left <= 0) { window.clearInterval(timer); renderExamResult(data, examSubmit(data.id, data, state, "timeout")); } }, 1000);
    focusStage();
  }
  function renderExamConfirm(data, state) {
    const c = examAnswerCounts(data.qs, state);
    const side = document.querySelector(".c-exam-side");
    if (!side) return;
    const old = byId("examConfirm");
    if (old) old.remove();
    side.insertAdjacentHTML("beforeend", `<div id="examConfirm" class="c-exam-confirm" role="dialog" aria-labelledby="exam-confirm-title"><h2 id="exam-confirm-title">Submit exam?</h2><p>${c.answered} answered · ${c.skipped} skipped · ${c.marked} marked.</p><button type="button" class="c-btn gold" id="examConfirmYes">Submit now</button><button type="button" class="c-page-btn" id="examConfirmNo">Keep working</button></div>`);
    byId("examConfirmYes").onclick = () => renderExamResult(data, examSubmit(data.id, data, state, "manual"));
    byId("examConfirmNo").onclick = () => byId("examConfirm").remove();
  }
  function renderExamResult(data, state) {
    const total = Number(state.total || data.qs.length), neg = Math.abs(Number(state.wrong || 0) * Number((data.meta.marks || {}).wrong == null ? -1 / 3 : (data.meta.marks || {}).wrong));
    const accuracy = state.correct + state.wrong ? Math.round(state.correct / (state.correct + state.wrong) * 100) : 0;
    const rows = data.qs.map((q, i) => ({ q, i, picked: state.answers[i] })).filter((x) => x.picked == null || Number(x.picked) !== Number(x.q.correctOptionIndex) || state.marked[x.i]);
    app.innerHTML = h`${topbar(data.id + " · Result", "#/plan/P01")}<main id="stage" class="c-wrap"><p class="c-eyebrow-plain">${esc(data.id)} · submitted</p><h1 class="c-h1">Your result</h1><div class="c-result-hero"><div><span>Score out of ${total}</span><b>${formatExamScore(state.score)}</b></div><div><span>Correct / wrong / skipped</span><b>${state.correct} / ${state.wrong} / ${state.skipped}</b></div><div><span>Accuracy</span><b>${accuracy}%</b></div></div><p class="c-result-note">Negative marks: −${formatExamScore(neg)}. ${state.wrong ? "Wrong answers cost marks; compare your L4/L5 guesses before retaking." : "No negative marks were incurred."}</p><section class="c-result-section"><h2 class="c-sec">Review</h2><div class="c-review-filter" role="group" aria-label="Review filter"><button type="button" class="c-page-btn active" data-review-filter="all">All</button><button type="button" class="c-page-btn" data-review-filter="wrong">Wrong</button><button type="button" class="c-page-btn" data-review-filter="skipped">Skipped</button><button type="button" class="c-page-btn" data-review-filter="marked">Marked</button></div><div id="examReviewList">${examReviewRows(rows, state)}</div></section></main>`;
    document.querySelectorAll("[data-review-filter]").forEach((b) => { b.onclick = () => { document.querySelectorAll("[data-review-filter]").forEach((x) => x.classList.toggle("active", x === b)); const f = b.dataset.reviewFilter; const filtered = data.qs.map((q, i) => ({ q, i, picked: state.answers[i] })).filter((x) => f === "wrong" ? x.picked != null && Number(x.picked) !== Number(x.q.correctOptionIndex) : f === "skipped" ? x.picked == null : f === "marked" ? state.marked[x.i] : x.picked == null || Number(x.picked) !== Number(x.q.correctOptionIndex) || state.marked[x.i]); byId("examReviewList").innerHTML = examReviewRows(filtered, state); }; });
    focusStage();
  }
  function examReviewRows(rows, state) {
    if (!rows.length) return '<p class="c-fine">Nothing in this filter.</p>';
    return rows.map(({ q, i, picked }) => { const ex = q.explanation || {}; const link = q.lessonBlockId ? q.lessonBlockId.split("/") : []; const href = link.length > 1 ? "#/learn/" + encodeURIComponent(link[0]) + "/" + encodeURIComponent(link[1]) : ""; return `<article class="c-review-item"><h3>Q${i + 1} · ${esc(q.qtype || "Question")}</h3><p>${esc(q.stem)}</p><p><b>Your answer:</b> ${picked == null ? "Skipped" : esc((q.options || [])[picked] || "—")} · <b>Key:</b> ${esc((q.options || [])[q.correctOptionIndex] || "—")}</p><p><b>Why:</b> ${esc(ex.correct || "Explanation unavailable")}</p>${Array.isArray(ex.perOption) ? `<ul class="c-why">${ex.perOption.map((x, oi) => `<li><b>${optionLetter(oi)}</b> ${esc(x)}</li>`).join("")}</ul>` : ""}<p><b>Fastest valid method:</b> ${esc(ex.fastestValidMethod || "Use the lesson method and eliminate each option.")}</p><p><b>Common trap:</b> ${esc(ex.commonTrap || "Check the question's exact condition before choosing.")}</p>${ex.teluguReasoning ? `<p lang="te" class="c-review-te">${esc(ex.teluguReasoning)}</p>` : ""}${href ? `<a class="c-unit-link" href="${href}">Revise this unit →</a>` : ""}</article>`; }).join("");
  }
  function screenExam(id) {
    if (!id) return notFound();
    app.innerHTML = h`${topbar("Exam", "#/plan/P01")}<main id="stage" class="c-wrap narrow"><h1 class="c-h1">Loading exam…</h1><p class="c-lead">Preparing the paper and restoring any saved attempt.</p></main>`;
    loadExam(id).then((data) => { const state = examRead(id); if (state && state.status === "submitted") renderExamResult(data, state); else if (state && state.status === "active") renderExam(data, state); else examInstructionScreen(data); }).catch((err) => { app.innerHTML = h`${topbar("Exam", "#/plan/P01")}<main id="stage" class="c-wrap narrow"><h1 class="c-h1">Exam not available</h1><p class="c-lead">${esc(err && err.message || "This exam is still being prepared.")}</p><p><a class="c-btn gold" href="#/plan/P01">Back to Week 1</a></p></main>`; focusStage(); });
  }
  function streamList(items) {
    return `<ul class="c-stream">${items.map((s) => `<li><b>${esc(s[0])}</b><span>${esc(s[1])}</span></li>`).join("")}</ul>`;
  }
  function screenPlan(weekId) {
    const weeks = planWeeks();
    if (!weeks.length) return notFound();
    const cal = calendarWeekId();
    if (!weekId) {
      const card = (w, i) => {
        const st = planWeekState(w);
        return `<a class="c-plan-wk ${st.key}${w.kind === "MOCK" ? " mock" : ""}" href="#/plan/${w.id}">
          <span class="c-plan-wk-n">${i + 1}</span>
          <span class="c-plan-wk-main"><b>${w.id}${w.mainsId ? " + " + w.mainsId : ""} · ${esc(w.focus)}</b><small>${esc([w.dates, w.ratio ? "Prelims:Mains " + w.ratio : "", w.kind === "MOCK" ? "Mocks only" : ""].filter(Boolean).join(" · ") || "Dates set after screening")}</small></span>
          <span class="c-chip ${st.key === "done" ? "ok" : st.key === "now" ? "now" : "mute"}">${st.key === "now" ? "Now" : st.key === "done" ? "Done" : (cal === w.id ? "Calendar week" : "Later")}</span>
        </a>`;
      };
      app.innerHTML = h`
      ${topbar("", "#/home")}
      <main id="stage" class="c-wrap" tabindex="-1">
        <p class="c-eyebrow-plain">APPSC Group 2</p>
        <h1 class="c-h1">Your Week 1–12 paired plan</h1>
        <p class="c-lead">Each screening packet runs alongside its paired mains packet. Weeks 11–20 of the mains sequence are awaiting owner confirmation.</p>
        <div class="c-plan-legend"><span><i class="now"></i>Now</span><span><i class="done"></i>Done</span><span><i class="later"></i>Opens later</span></div>
        <h2 class="c-sec">Paired weeks · P01 + M01 through P12 + M12</h2>
        <div class="c-plan-grid">${weeks.map(card).join("")}</div>
      </main>`;
      announce("12-week paired plan");
      return focusStage();
    }
    const w = OrbitPlan.week(weekId);
    if (!w) return notFound();
    const idx = weeks.indexOf(w);
    const st = planWeekState(w);
    const prev = weeks[idx - 1], next = weeks[idx + 1];
    const live = st.key !== "later" ? weekTopics() : [];
    const liveP = live.filter((t) => t.examStage === "SCREENING"), liveM = live.filter((t) => t.examStage !== "SCREENING");
    const col = (title, sub, planItems, liveItems) => (planItems.length || liveItems.length) ? h`
      <section class="c-split-col">
        <h2 class="c-split-h">${title} <span class="c-fine">${sub}</span></h2>
        ${liveItems.length ? `<div class="c-wk-list">${liveItems.map(weekRow).join("")}</div>` : streamList(planItems)}
      </section>` : "";
    app.innerHTML = h`
    ${topbar("", "#/plan")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <p class="c-eyebrow-plain"><a class="c-crumb" href="#/plan">Paired plan</a> · Week ${idx + 1} of ${weeks.length}</p>
      <h1 class="c-h1">Week ${idx + 1} · ${w.id}${w.mainsId ? " + " + w.mainsId : ""} · ${esc(w.focus)}</h1>
      <p class="c-lead">${esc([w.dates, w.ratio ? "Time split prelims:mains " + w.ratio : "", w.kind === "MOCK" ? "No new lessons: mocks and error review" : ""].filter(Boolean).join(" · ") || "Mains week: dates are set after the screening test.")}</p>
      ${st.key === "later" ? `<div class="c-progress-card"><b>Opens later.</b> <span class="c-fine">Lessons for this week will appear here when they are ready and the week before is finished.</span></div>`
        : `<div class="c-progress-card"><div class="c-pc-top"><b>${st.key === "done" ? "Week finished" : st.done + " of " + st.total + " topics done"}</b><a class="c-see-all" href="#/home">Go to Today →</a></div><div class="c-bar"><span style="width:${st.total ? Math.round(st.done / st.total * 100) : 0}%"></span></div></div>`}
      ${w.id === "P01" ? examPlanBlock() : ""}
      <div class="c-split">
        ${col("Prelims", "screening test", w.prelims, liveP)}
        ${col("Mains", w.phase === "PRELIMS" ? "foundation" : "four papers' streams", w.mains, liveM)}
      </div>
      <div class="c-pager">
        ${prev ? `<a class="c-page-btn" href="#/plan/${prev.id}">← ${prev.id}</a>` : ""}
        ${next ? `<a class="c-page-btn primary" href="#/plan/${next.id}">${next.id} →</a>` : ""}
      </div>
    </main>`;
    announce(w.id + " plan");
    focusStage();
  }

  /* The chapter Home should send the student to right now. */
  function homeTarget() {
    const pos = getPos();
    const posCh = pos && pos.chapterId ? CD.chapter(pos.chapterId) : null;
    if (posCh && posCh.playable && !chapterDone(posCh)) return { ch: posCh, resumed: true };
    const t = CA && CA.firstEligible(academyHelpers());
    const ch = t && t.chapterId && t.playable ? CD.chapter(t.chapterId) : null;
    if (ch && ch.playable) return { ch, resumed: false };
    return { ch: null, resumed: false };
  }

  function todayPlan(ch) {
    const start = new Date(); start.setHours(0, 0, 0, 0);
    const t0 = start.getTime();
    const p = progressGet();
    const readToday = Object.values(p.understood || {}).filter((u) => u && u.at >= t0).length;
    let mcqToday = 0;
    if (ch && ch.getPractice) mcqToday = ch.getPractice().filter((q) => { const r = practiceRecord(q.ref); return r && r.at >= t0; }).length;
    const mistakes = reviewLog().length;
    const items = [];
    items.push({ done: readToday >= 1, text: "Read 1 unit", meta: readToday >= 1 ? "done" : "0 / 1", href: ch ? "#/learn/" + ch.id + "/" + nextUnitIndex(ch) : "#/courses" });
    if (ch && ch.hasOriginalPractice) items.push({ done: mcqToday >= 10, text: "Answer 10 MCQs · " + ch.title, meta: Math.min(mcqToday, 10) + " / 10", href: "#/practice/" + ch.id });
    items.push({ done: mistakes === 0, text: mistakes ? "Redo " + Math.min(mistakes, 3) + " past mistake" + (Math.min(mistakes, 3) === 1 ? "" : "s") : "No mistakes waiting", meta: mistakes ? mistakes + " waiting" : "clear", href: "#/revision-hub" });
    return items;
  }

  function screenHome() {
    const fail = window.__premiumLoadError;
    const subjects = CA ? CA.coursesFromRegistry(CD.chapterList()) : [];
    const target = homeTarget();
    const ch = target.ch;
    const hour = new Date().getHours();
    const greet = hour < 12 ? "Good morning" : (hour < 17 ? "Good afternoon" : "Good evening");

    let hero;
    if (ch) {
      const ni = nextUnitIndex(ch);
      const sec = ch.sections[ni];
      const pr = chapterProgress(ch);
      const topic = CA && CA.topicByChapter(ch.id);
      hero = h`
      <section class="c-hero" aria-label="Continue learning">
        <p class="c-hero-k">${target.resumed ? "Continue" : "Start here"} · ${esc(topic ? topic.subjectLabel : (ch.course || ""))}</p>
        <h2 class="c-hero-t">${esc(ch.title)}</h2>
        <p class="c-hero-s">Next: Unit ${ni + 1} · ${esc(sec ? sec.title : "")} · about ${unitMinutes(sec)} min</p>
        <div class="c-bar"><span style="width:${pr.pct}%"></span></div>
        <p class="c-fine">${pr.done} of ${pr.total} units understood</p>
        <div class="c-hero-a">
          <a class="c-btn gold" href="#/learn/${esc(ch.id)}/${ni}">${pr.done ? "Continue unit " + (ni + 1) : "Start unit 1"}</a>
          <a class="c-btn ghost" href="#/chapter/${esc(ch.id)}">Chapter overview</a>
        </div>
      </section>`;
    } else {
      hero = h`<section class="c-hero"><h2 class="c-hero-t">Choose a subject to begin</h2><p class="c-hero-s">Pick any subject below to see its chapters.</p></section>`;
    }

    const plan = todayPlan(ch);
    const topics = weekTopics();
    const doneN = topics.filter((t) => topicState(t) === "COMPLETED").length;
    const readyN = topics.filter((t) => topicState(t) !== "NOT_READY").length;

    app.innerHTML = h`
    ${topbar("", null)}
    <main id="stage" class="c-wrap c-home" tabindex="-1">
      <p class="c-eyebrow-plain">${esc(new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" }))} · Week 1</p>
      <h1 class="c-h1">${greet}, ${esc(who().split(/\s+/)[0] || "learner")}.</h1>
      <p class="c-lead">Your APPSC Group 2 preparation for today.</p>
      ${fail ? `<div class="c-callout-gap" role="alert">Some lessons could not be loaded. Check your connection and refresh.${dev(" " + esc(fail))}</div>` : ""}

      <div class="c-home-grid">
        ${hero}
        <section class="c-card-plain" aria-label="Today's plan">
          <h2 class="c-card-h">Today's plan</h2>
          <ul class="c-plan">
            ${plan.map((it) => `<li><a href="${it.href}" class="${it.done ? "done" : ""}"><span class="c-dot ${it.done ? "done" : ""}" aria-hidden="true">${it.done ? "✓" : ""}</span><span>${esc(it.text)}</span><small>${esc(it.meta)}</small></a></li>`).join("")}
          </ul>
        </section>
      </div>

      <section class="c-home-sec" aria-label="This week">
        <div class="c-sec-head"><h2 class="c-sec">This week · P01 + M01</h2><a class="c-see-all" href="#/plan">See the paired plan →</a></div>
        <p class="c-fine">${doneN} of ${topics.length} topics done · ${readyN} ready to study</p>
        <div class="c-bar"><span style="width:${topics.length ? Math.round((doneN / topics.length) * 100) : 0}%"></span></div>
        ${topics.length ? h`<div class="c-split">
          ${[["Prelims", "screening test", topics.filter((t) => t.examStage === "SCREENING")], ["Mains", "foundation", topics.filter((t) => t.examStage !== "SCREENING")]].map((g) => {
            const d = g[2].filter((t) => topicState(t) === "COMPLETED").length;
            return `<section class="c-split-col"><h3 class="c-split-h">${g[0]} <span class="c-fine">${g[1]} · ${d}/${g[2].length} done</span></h3><div class="c-wk-list">${g[2].map(weekRow).join("")}</div></section>`;
          }).join("")}
        </div>` : "<p class='c-fine'>This week's plan isn't available yet.</p>"}
      </section>

      <section id="explore-courses" class="c-home-sec" aria-label="Subjects">
        <div class="c-sec-head">
          <h2 class="c-sec">All subjects</h2>
          <a class="c-see-all" href="#/courses">See all →</a>
        </div>
        ${subjects.length
          ? `<div class="c-subj-grid">${subjects.map(subjectCard).join("")}</div>`
          : "<p class='c-fine'>No subjects are available yet.</p>"}
      </section>
    </main>`;
    announce("Today");
    focusStage();
  }

  /* FE-004 — SUBJECT DETAIL: registered chapters for one subject with honest
     Study / Continue / Review / Coming Soon actions. Data-driven from the registry. */
  function screenSubject(slug) {
    const sub = subjectBySlug(slug);
    if (!sub) return notFound();
    const rows = (sub.chapters || []).map((ch, i) => {
      const st = chapterStatus(ch);
      const ready = ch.playable;
      const pr = ready ? chapterProgress(ch) : null;
      const t = CA && CA.topicByChapter(ch.id);
      const action = !ready ? "Coming soon"
        : (st === "LOCKED" ? "Locked"
          : (st === "COMPLETED" ? "Review"
            : (st === "IN_PROGRESS" ? "Continue" : "Start")));
      const hrefable = ready && st !== "LOCKED";
      const tag = hrefable ? "a" : "div";
      const hrefAttr = hrefable ? ` href="#/chapter/${ch.id}"` : "";
      const metaParts = [];
      if (ready) {
        const units = (ch.sections || []).filter((s) => s && s.id).length || ch.sectionCount || 0;
        const mcq = ch.getPractice ? ch.getPractice().length : (ch.questionCount || 0);
        metaParts.push(units + " units");
        if (chapterMinutes(ch)) metaParts.push("about " + fmtMinutes(chapterMinutes(ch)));
        if (mcq) metaParts.push(mcq + " MCQs");
        if (pr && pr.done) metaParts.push(pr.done + "/" + pr.total + " understood");
      } else {
        metaParts.push(COPY.notReady);
      }
      if (st === "LOCKED" && t) metaParts.push(lockedReason(t));
      else if (ready && orderHint(t)) metaParts.push(orderHint(t));
      return h`
      <${tag} class="ac-topic ${st === "COMPLETED" ? "done" : ""} ${hrefable ? "" : "is-locked"}"${hrefAttr}>
        <span class="n">${st === "COMPLETED" ? "✓" : (i + 1)}</span>
        <div>
          <b>${esc(ch.title)}</b>
          <small>${esc(metaParts.join(" · "))}</small>
        </div>
        <span class="c-subj-act ${hrefable ? st : "muted"}">${esc(action)}</span>
      </${tag}>`;
    }).join("");
    const readyN = (sub.chapters || []).filter((c) => c.playable).length;

    app.innerHTML = h`
    ${topbar("", "#/courses")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <p class="c-eyebrow-plain"><a href="#/courses" class="c-crumb">Subjects</a></p>
      <div class="c-subj-hero">
        <span class="c-subj-hero-ico">${subjectIcon(sub.label)}</span>
        <div>
          <h1 class="c-h1">${esc(sub.label)}</h1>
          <p class="c-lead">${readyN ? readyN + " chapter" + (readyN === 1 ? "" : "s") + " ready to study." : "Chapters for this subject are coming soon."}</p>
        </div>
      </div>
      <div class="c-subj-list">${rows || "<p class='c-fine'>No chapters for this subject yet.</p>"}</div>
    </main>`;
    announce(sub.label + " chapters");
    focusStage();
  }

  function screenWeek() {
    const topics = weekTopics();
    if (!topics.length) {
      app.innerHTML = h`${topbar("", "#/home")}<main id="stage" class="c-wrap" tabindex="-1"><h1 class="c-h1">This week</h1><p class="c-lead">This week's plan isn't available yet.</p></main>`;
      return focusStage();
    }
    const doneN = topics.filter((t) => topicState(t) === "COMPLETED").length;
    const group = (id, label, note) => {
      const rows = topics.filter((t) => t.groupId === id);
      if (!rows.length) return "";
      return h`<h2 class="c-sec">${label} <span class="c-fine">${rows.length} topics</span></h2>${note ? `<p class="c-fine">${note}</p>` : ""}<div class="c-wk-list">${rows.map(weekRow).join("")}</div>`;
    };
    app.innerHTML = h`
    ${topbar("", "#/home")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <p class="c-eyebrow-plain">Week 1 · APPSC Group 2</p>
      <h1 class="c-h1">This week's topics</h1>
      <p class="c-lead">${doneN} of ${topics.length} done. Finish a topic by marking all its units as understood.</p>
      <div class="c-bar"><span style="width:${Math.round((doneN / topics.length) * 100)}%"></span></div>
      ${group("prelims", "Screening (Prelims)", "")}
      ${group("mains-foundation", "Mains foundation", "Deeper topics that build towards the Mains papers.")}
      ${dev(h`<section class="c-note-panel"><h3>Mentor notes</h3><p class="c-fine">Packet ${esc(((CA.ready() || {}).packet || {}).id || "")}. Topic status here is this player's lesson progress only; it does not touch the official unlock contract.</p></section>`)}
    </main>`;
    announce("This week");
    focusStage();
  }

  function screenCourses() {
    const subjects = CA ? CA.coursesFromRegistry(CD.chapterList()) : [];
    app.innerHTML = h`
    ${topbar("", "#/home")}
    <main id="stage" class="c-wrap c-home" tabindex="-1">
      <h1 class="c-h1">Subjects</h1>
      <p class="c-lead">Choose a subject to see its chapters.</p>
      ${subjects.length
        ? `<div class="c-subj-grid">${subjects.map(subjectCard).join("")}</div>`
        : "<p class='c-fine'>No subjects are available yet.</p>"}
    </main>`;
    announce("Subjects");
    focusStage();
  }

  function orderedPlayable() {
    const subjects = CA ? CA.coursesFromRegistry(CD.chapterList()) : [];
    const out = [];
    subjects.forEach((s) => (s.chapters || []).forEach((ch) => {
      const full = CD.chapter(ch.id) || ch;
      if (full.playable && full.hasOriginalPractice) out.push({ ch: full, subject: s.label });
    }));
    return out;
  }

  function screenPracticeHub() {
    const rows = orderedPlayable().map(({ ch, subject }) => {
      const s = practiceStats(ch);
      const n = s.total || ch.questionCount || 0;
      const acc = s.answered ? Math.round((s.right / s.answered) * 100) + "% right" : "";
      return h`<a class="ac-topic" href="#/practice/${ch.id}">
        <span class="n c-subj-ico sm">${subjectIcon(subject)}</span>
        <div><b>${esc(ch.title)}</b><small>${esc(subject)} · ${s.answered}/${n} answered${acc ? " · " + acc : ""}</small></div>
        <span class="c-subj-act ${s.answered ? "IN_PROGRESS" : ""}">${s.answered ? (s.answered >= n ? "Review" : "Resume") : "Start"}</span>
      </a>`;
    }).join("");
    app.innerHTML = h`
    ${topbar("", "#/home")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <h1 class="c-h1">Practice</h1>
      <p class="c-lead">MCQs for each chapter, with a reason for every option. Pick up where you left off.</p>
      ${rows || "<p class='c-fine'>No practice questions are available yet.</p>"}
    </main>`;
    announce("Practice");
    focusStage();
  }

  function screenRevisionHub() {
    const log = reviewLog();
    const byCh = {};
    log.forEach((m) => { (byCh[m.chapterId] = byCh[m.chapterId] || []).push(m); });
    const mistakeBlocks = Object.keys(byCh).map((cid) => h`
      <h3 class="c-rev-h">${esc(chapterTitle(cid))} <span class="c-fine">${byCh[cid].length} to redo</span></h3>
      <div class="c-review-list">${byCh[cid].slice(0, 10).map((m) => h`<div class="c-review-item">
        <p>${esc((m.q || "").length > 170 ? m.q.slice(0, 170) + "…" : m.q)}${(m.times || 1) > 1 ? ` <span class="c-chip mute">missed ${m.times}×</span>` : ""}</p>
        <a class="c-chip-btn" href="#/${m.mode === "pyq" ? "pyq" : "redo"}/${esc(m.chapterId)}/${encodeURIComponent(m.ref)}">Redo →</a>
      </div>`).join("")}</div>
      ${byCh[cid].length > 10 ? `<p><a class="c-see-all" href="#/practice-results/${esc(cid)}">See all ${byCh[cid].length} →</a></p>` : ""}`).join("");
    const fixedN = fixedLog().length;
    const sheets = orderedPlayable().filter(({ ch }) => chapterProgress(ch).done > 0).map(({ ch, subject }) => h`
      <a class="ac-topic" href="#/revise/${ch.id}">
        <span class="n c-subj-ico sm">${subjectIcon(subject)}</span>
        <div><b>${esc(ch.title)}</b><small>One-page summary · ${chapterProgress(ch).done} units studied</small></div>
        <span class="c-subj-act">Revise</span>
      </a>`).join("");
    app.innerHTML = h`
    ${topbar("", "#/home")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <h1 class="c-h1">Revise</h1>
      <p class="c-lead">Redo the questions you got wrong, then skim the one-page summary of each chapter you've studied.</p>
      <h2 class="c-sec">Mistakes to redo <span class="c-fine">${log.length} waiting${fixedN ? " · " + fixedN + " fixed so far" : ""}</span></h2>
      ${mistakeBlocks || "<div class='c-empty'><div class='c-empty-ico'>✓</div><p>No mistakes waiting. Questions you get wrong in Practice appear here.</p></div>"}
      <h2 class="c-sec">Chapter summaries</h2>
      ${sheets || "<p class='c-fine'>Summaries appear here once you've studied a unit.</p>"}
    </main>`;
    announce("Revise");
    focusStage();
  }

  /* ======================================================================
     FAMILY VIEW — #/family. Parents and the monitor see the student's
     progress from Supabase (orbit:* rows), in plain English + Telugu.
     ====================================================================== */
  function famT(en, te) { return `<span class="f-en">${en}</span><span class="f-te" lang="te">${te}</span>`; }
  function famAgo(t) {
    if (!t) return { en: "never", te: "ఇంకా లేదు" };
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 60) return { en: Math.max(1, m) + " min ago", te: Math.max(1, m) + " నిమిషాల క్రితం" };
    const hrs = Math.round(m / 60);
    if (hrs < 24) return { en: hrs + " hour" + (hrs === 1 ? "" : "s") + " ago", te: hrs + " గంటల క్రితం" };
    const d = Math.round(hrs / 24);
    return { en: d + " day" + (d === 1 ? "" : "s") + " ago", te: d + " రోజుల క్రితం" };
  }
  function famLevel(right, answered) {
    if (!answered) return { cls: "none", en: "Not started", te: "ఇంకా మొదలుపెట్టలేదు" };
    if (answered < 5) return { cls: "few", en: "Just started", te: "ఇప్పుడే మొదలుపెట్టాడు" };
    const p = right / answered;
    if (p >= 0.75) return { cls: "good", en: "Good", te: "బాగుంది" };
    if (p >= 0.5) return { cls: "ok", en: "Okay", te: "పర్వాలేదు" };
    return { cls: "low", en: "Needs practice", te: "ఇంకా సాధన కావాలి" };
  }

  function screenFamily() {
    if (!canMonitor()) { location.replace("#/home"); return; }
    const studentLabel = FAMILY_STUDENT.replace(/([a-z])([A-Z])/g, "$1 $2");
    app.innerHTML = h`
    ${topbar("", isParent() ? null : "#/home")}
    <main id="stage" class="c-wrap c-family" tabindex="-1" aria-busy="true">
      <h1 class="c-h1">${famT(esc(studentLabel) + "'s progress", "కృష్ణ చేతన్ ప్రగతి")}</h1>
      <div class="c-skel-card"></div><div class="c-skel-card short"></div>
    </main>`;
    focusStage();
    const fail = (msg) => {
      const m = byId("stage"); if (!m) return;
      m.removeAttribute("aria-busy");
      m.innerHTML = `<h1 class="c-h1">${famT(esc(studentLabel) + "'s progress", "కృష్ణ చేతన్ ప్రగతి")}</h1>
        <div class="f-card f-empty"><p>${famT(msg.en, msg.te)}</p><button class="c-btn gold" id="famRetry">${famT("Try again", "మళ్ళీ ప్రయత్నించండి")}</button></div>`;
      byId("famRetry").onclick = () => screenFamily();
    };
    if (!window.Supa || !Supa.studentByName) return fail({ en: "Can't reach the progress server. Check the internet connection.", te: "సర్వర్ అందుబాటులో లేదు. ఇంటర్నెట్ చూడండి." });
    Supa.studentByName(FAMILY_STUDENT).then((prof) => {
      if (!prof) return fail({ en: studentLabel + " hasn't signed in yet.", te: "కృష్ణ చేతన్ ఇంకా లాగిన్ అవ్వలేదు." });
      return Supa.orbitProgress(prof.id).then((rows) => {
        if (rows == null) return fail({ en: "Couldn't load progress. Check the internet connection.", te: "ప్రగతి లోడ్ కాలేదు. ఇంటర్నెట్ చూడండి." });
        renderFamily(studentLabel, rows);
      });
    }).catch(() => fail({ en: "Couldn't load progress. Check the internet connection.", te: "ప్రగతి లోడ్ కాలేదు. ఇంటర్నెట్ చూడండి." }));
  }

  function renderFamily(studentLabel, rows) {
    const U = new Map(), Q = new Map(), M = new Map();
    let last = 0;
    rows.forEach((r) => {
      const t = Date.parse(r.updated_at) || 0;
      if (t > last) last = t;
      const k = r.topic_key;
      if (k.indexOf("orbit:u:") === 0) U.set(k.slice(8), { done: r.done, t });
      else if (k.indexOf("orbit:q:") === 0) Q.set(k.slice(8), { right: r.done, t });
      else if (k.indexOf("orbit:m:") === 0) M.set(k.slice(8), { waiting: r.done, t });
    });
    const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime(); };
    const today = dayStart(Date.now());
    const todayUnits = [...U.values()].filter((u) => u.done && u.t >= today).length;
    const todayQs = [...Q.values()].filter((q) => q.t >= today).length;

    /* Per chapter, every playable chapter (including ones whose MCQs aren't published yet). */
    const subjects = CA ? CA.coursesFromRegistry(CD.chapterList()) : [];
    const chs = [];
    subjects.forEach((s) => (s.chapters || []).forEach((c) => { const ch = CD.chapter(c.id) || c; if (ch.playable) chs.push({ ch, subject: s.label }); }));
    const refInfo = new Map();
    const perCh = chs.map(({ ch, subject }) => {
      const secs = (ch.sections || []).filter((s) => s && s.id);
      const unitsDone = secs.filter((s) => (U.get(s.id) || {}).done).length;
      const pool = ch.getPractice ? ch.getPractice() : [];
      pool.forEach((q) => refInfo.set(q.ref, { q, ch }));
      const answered = pool.filter((q) => Q.has(q.ref));
      const right = answered.filter((q) => Q.get(q.ref).right).length;
      const topic = CA && CA.topicByChapter(ch.id);
      return { ch, subject, stage: topic ? topic.examStage : "", units: secs.length, unitsDone, mcq: pool.length, answered: answered.length, right };
    });
    const totUnits = perCh.reduce((n, c) => n + c.units, 0), doneUnits = perCh.reduce((n, c) => n + c.unitsDone, 0);
    const totAns = perCh.reduce((n, c) => n + c.answered, 0), totRight = perCh.reduce((n, c) => n + c.right, 0);
    const waiting = [...M.entries()].filter((e) => e[1].waiting), fixedN = [...M.values()].filter((m) => !m.waiting).length;
    const wkTopics = weekTopics();
    const topicsDone = wkTopics.filter((t) => { const c = perCh.find((x) => x.ch.id === t.chapterId); return c && c.units && c.unitsDone === c.units; }).length;

    /* Last 7 days: units understood + questions answered per day. */
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const s = today - i * 864e5, e = s + 864e5;
      const u = [...U.values()].filter((x) => x.done && x.t >= s && x.t < e).length;
      const q = [...Q.values()].filter((x) => x.t >= s && x.t < e).length;
      days.push({ s, u, q, n: u + q });
    }
    const maxN = Math.max(1, ...days.map((d) => d.n));
    const activeDays = days.filter((d) => d.n).length;
    const ago = famAgo(last);
    const studiedToday = todayUnits + todayQs > 0;
    const lvl = famLevel(totRight, totAns);
    const dayName = (t) => new Date(t).toLocaleDateString("en-IN", { weekday: "short" });

    const chRow = (c) => {
      const l = famLevel(c.right, c.answered);
      const pct = c.units ? Math.round(c.unitsDone / c.units * 100) : 0;
      return `<div class="f-ch">
        <div class="f-ch-top"><b>${esc(c.ch.title)}</b><span class="f-pill ${c.unitsDone === c.units && c.units ? "good" : (c.unitsDone ? "ok" : "none")}">${c.unitsDone === c.units && c.units ? famT("Finished", "పూర్తైంది") : (c.unitsDone ? famT("Studying", "చదువుతున్నాడు") : famT("Not started", "మొదలుపెట్టలేదు"))}</span></div>
        <div class="f-ch-bar"><span style="width:${pct}%"></span></div>
        <div class="f-ch-meta">
          <span>${famT("Lessons", "పాఠాలు")} <b>${c.unitsDone}/${c.units}</b></span>
          <span>${famT("Questions", "ప్రశ్నలు")} <b>${c.mcq ? c.answered + "/" + c.mcq : "–"}</b></span>
          <span class="f-lvl ${l.cls}">${c.mcq ? famT(l.en, l.te) : famT("Questions coming", "ప్రశ్నలు త్వరలో")}</span>
        </div>
      </div>`;
    };
    const group = (title, list) => list.length ? `<section class="f-group"><h3>${title}</h3>${list.map(chRow).join("")}</section>` : "";
    const pre = perCh.filter((c) => c.stage === "SCREENING"), mains = perCh.filter((c) => c.stage && c.stage !== "SCREENING"), other = perCh.filter((c) => !c.stage);

    const mistakeList = waiting.slice().sort((a, b) => b[1].t - a[1].t).slice(0, 8).map(([ref, m]) => {
      const info = refInfo.get(ref);
      return `<li><b>${info ? esc(info.ch.title) : "—"}</b><span>${info ? esc(info.q.q) : esc(ref)}</span><small>${esc(famAgo(m.t).en)}</small></li>`;
    }).join("");

    const m = byId("stage");
    if (!m) return;
    m.removeAttribute("aria-busy");
    m.innerHTML = h`
      <p class="c-eyebrow-plain">${famT("APPSC Group 2 · Week 1 (P01 + M01)", "APPSC గ్రూప్ 2 · 1వ వారం")}</p>
      <h1 class="c-h1">${famT(esc(studentLabel) + "'s progress", "కృష్ణ చేతన్ ప్రగతి")}</h1>

      <section class="f-today ${studiedToday ? "yes" : "no"}">
        <span class="f-today-ico" aria-hidden="true">${studiedToday ? "✓" : "…"}</span>
        <div>
          <b>${studiedToday ? famT("Studied today", "ఈరోజు చదివాడు") : famT("Not studied yet today", "ఈరోజు ఇంకా చదవలేదు")}</b>
          <p>${studiedToday ? famT(todayUnits + (todayUnits === 1 ? " lesson" : " lessons") + " and " + todayQs + (todayQs === 1 ? " question" : " questions") + " today", "ఈరోజు " + todayUnits + " పాఠాలు, " + todayQs + " ప్రశ్నలు") : ""}
             ${famT("Last studied " + ago.en, "చివరిసారి చదివింది: " + ago.te)}</p>
        </div>
      </section>

      <div class="f-stats">
        <div class="f-stat"><small>${famT("This week's topics finished", "ఈ వారం పూర్తైన అంశాలు")}</small><b>${topicsDone}<i>/${wkTopics.length || perCh.length}</i></b></div>
        <div class="f-stat"><small>${famT("Lessons understood", "అర్థమైన పాఠాలు")}</small><b>${doneUnits}<i>/${totUnits}</i></b></div>
        <div class="f-stat"><small>${famT("Questions answered", "జవాబిచ్చిన ప్రశ్నలు")}</small><b>${totAns}</b><span class="f-lvl ${lvl.cls}">${totAns ? Math.round(totRight / totAns * 100) + "% · " : ""}${famT(lvl.en, lvl.te)}</span></div>
        <div class="f-stat"><small>${famT("Mistakes to correct", "సరిదిద్దాల్సిన తప్పులు")}</small><b>${waiting.length}</b><span class="f-sub">${famT(fixedN + " corrected", fixedN + " సరిదిద్దాడు")}</span></div>
      </div>

      <section class="f-card">
        <h2>${famT("Last 7 days", "గత 7 రోజులు")} <small>${famT(activeDays + " of 7 days studied", "7 రోజుల్లో " + activeDays + " రోజులు చదివాడు")}</small></h2>
        <div class="f-week" role="img" aria-label="${days.map((d) => dayName(d.s) + ": " + d.u + " lessons, " + d.q + " questions").join("; ")}">
          ${days.map((d) => `<div class="f-day${d.s === today ? " today" : ""}"><span class="f-day-n">${d.n || ""}</span><span class="f-day-bar"><i style="height:${Math.round(d.n / maxN * 100)}%"></i></span><span class="f-day-l">${dayName(d.s)}</span></div>`).join("")}
        </div>
        <p class="f-note">${famT("Each bar = lessons understood + questions answered that day.", "ప్రతి బార్ = ఆ రోజు అర్థమైన పాఠాలు + జవాబిచ్చిన ప్రశ్నలు.")}</p>
      </section>

      <section class="f-card">
        <h2>${famT("Subject by subject", "సబ్జెక్టుల వారీగా")}</h2>
        ${group(famT("Prelims (P01)", "ప్రిలిమ్స్ (P01)"), pre)}
        ${group(famT("Mains (M01)", "మెయిన్స్ (M01)"), mains)}
        ${group(famT("Other", "ఇతర"), other)}
      </section>

      ${waiting.length ? h`<details class="f-card f-mistakes">
        <summary>${famT("See the questions he got wrong (" + waiting.length + ")", "తప్పుగా జవాబిచ్చిన ప్రశ్నలు చూడండి (" + waiting.length + ")")}</summary>
        <ul>${mistakeList}</ul>
      </details>` : ""}

      <section class="f-card f-help">
        <h2>${famT("How to read this", "ఇది ఎలా చూడాలి")}</h2>
        <ul>
          <li>${famT("<b>Lessons understood</b>: he read a lesson and pressed “Got it”.", "<b>అర్థమైన పాఠాలు</b>: పాఠం చదివి “Got it” నొక్కాడు.")}</li>
          <li>${famT("<b>Good</b> = 75% or more answers right. <b>Okay</b> = 50–74%. <b>Needs practice</b> = below 50%.", "<b>బాగుంది</b> = 75% లేదా ఎక్కువ సరైనవి. <b>పర్వాలేదు</b> = 50–74%. <b>ఇంకా సాధన కావాలి</b> = 50% కంటే తక్కువ.")}</li>
          <li>${famT("<b>Mistakes to correct</b>: questions he got wrong and hasn't redone correctly yet.", "<b>సరిదిద్దాల్సిన తప్పులు</b>: తప్పు చేసి, ఇంకా సరిగ్గా మళ్ళీ చేయని ప్రశ్నలు.")}</li>
        </ul>
      </section>

      <div class="f-actions">
        <button class="c-btn ghost" id="famRefresh">${famT("Refresh", "రిఫ్రెష్")}</button>
        <button class="c-btn ghost" id="famLang" aria-pressed="${document.body.classList.contains("fam-te-only") ? "true" : "false"}">${famT("తెలుగు only", "English + తెలుగు")}</button>
        ${isParent() ? `<button class="c-btn ghost" id="famOut">${famT("Log out", "లాగౌట్")}</button>` : ""}
      </div>`;
    byId("famRefresh").onclick = () => screenFamily();
    byId("famLang").onclick = () => { document.body.classList.toggle("fam-te-only"); try { localStorage.setItem("orbit_fam_te", document.body.classList.contains("fam-te-only") ? "1" : "0"); } catch (e) { /* private mode */ } renderFamily(studentLabel, rows); };
    const out = byId("famOut");
    if (out) out.onclick = () => { if (window.Supa) Supa.logout(); location.href = "login.html"; };
    announce(studentLabel + " progress");
  }

  function screenProgress() {
    const attempts = jget(sk("attempts"), []);
    const rows = orderedPlayable().map(({ ch }) => {
      const pr = chapterProgress(ch);
      const s = practiceStats(ch);
      return h`<tr><td><a href="#/chapter/${ch.id}">${esc(ch.title)}</a></td><td class="num">${pr.done}/${pr.total}</td><td class="num">${s.answered}/${s.total}</td><td class="num">${s.answered ? Math.round((s.right / s.answered) * 100) + "%" : "–"}</td><td class="num">${reviewLog().filter((m) => m.chapterId === ch.id).length || "–"}</td></tr>`;
    }).join("");
    const topics = weekTopics();
    const doneN = topics.filter((t) => topicState(t) === "COMPLETED").length;
    const allUnits = orderedPlayable().reduce((n, { ch }) => n + chapterProgress(ch).done, 0);
    const allAns = orderedPlayable().reduce((a, { ch }) => { const s = practiceStats(ch); a.n += s.answered; a.r += s.right; return a; }, { n: 0, r: 0 });
    app.innerHTML = h`
    ${topbar("", "#/home")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <h1 class="c-h1">Your progress</h1>
      <p class="c-lead">${esc(who())} · saved on this device</p>
      <div class="ac-stat-row">
        <div class="ac-stat"><small>This week's topics done</small><b>${doneN}/${topics.length}</b></div>
        <div class="ac-stat"><small>Units understood</small><b>${allUnits}</b></div>
        <div class="ac-stat"><small>MCQs answered</small><b>${allAns.n}${allAns.n ? ` <span class="c-dim">· ${Math.round((allAns.r / allAns.n) * 100)}% right</span>` : ""}</b></div>
        <div class="ac-stat"><small>Mistakes to redo</small><b>${reviewLog().length}${fixedLog().length ? ` <span class="c-dim">· ${fixedLog().length} fixed</span>` : ""}</b></div>
      </div>
      <h2 class="c-sec">By chapter</h2>
      <div class="c-tw"><table class="c-ptable">
        <thead><tr><th>Chapter</th><th class="num">Units</th><th class="num">MCQs</th><th class="num">Right</th><th class="num">To redo</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      <h2 class="c-sec">Finished practice rounds</h2>
      ${attempts.length ? `<ul class="c-att-list">${attempts.slice(0, 10).map((a) => `<li class="c-att"><b>${esc(chapterTitle(a.chapterId))}</b><span>${a.correct}/${a.n} right</span><small>${esc(new Date(a.at).toLocaleString("en-IN"))}</small></li>`).join("")}</ul>` : "<p class='c-fine'>When you press Finish practice, the round is saved here.</p>"}
      <div class="c-me-actions">
        <a class="c-btn ghost" href="#/prefs">Reading settings</a>
        <button class="c-btn ghost" type="button" id="meSignOut">Log out</button>
      </div>
      ${dev(`<p class="c-fine prov">Storage key ${esc(sk("progress"))}</p>`)}
    </main>`;
    const so = byId("meSignOut");
    if (so) so.onclick = () => { if (window.Supa) Supa.logout(); location.href = "login.html"; };
    announce("Progress");
    focusStage();
  }




  function screenDashboard() { screenHome(); }

  /* ======================================================================
     SCREEN B — CHAPTER OVERVIEW
     ====================================================================== */
  function chapterHeader(ch) {
    const topic = CA && CA.topicByChapter(ch.id);
    const units = (ch.sections || []).filter((s) => s && s.id).length;
    const mcq = ch.getPractice ? ch.getPractice().length : 0;
    const bits = [units + " units", "about " + fmtMinutes(chapterMinutes(ch))];
    if (mcq) bits.push(mcq + " MCQs");
    return h`
      ${previewBanner(ch)}
      <p class="c-eyebrow-plain">${topic ? esc(topic.subjectLabel) + " · " + esc(stageLabel(topic)) : esc(ch.course || "")}</p>
      <h1 class="c-h1">${esc(ch.title)}</h1>
      <p class="c-fine c-ch-meta">${esc(bits.join(" · "))}</p>
      ${dev(`<p class="c-status-row">${statusBadge(ch)}</p><p class="c-fine prov">Source ${esc(ch.sourceFolder)}${ch.contentHash ? " · hash " + esc(ch.contentHash.slice(0, 12)) : ""}</p>`)}`;
  }

  function screenChapter(id) {
    const flow = CD.learnFlow(id);
    const ch = flow.chapter;
    if (!ch) return notFound();

    if (!ch.playable) {
      app.innerHTML = h`
      ${topbar(ch.title, "#/courses")}
      <main id="stage" class="c-wrap" tabindex="-1">
        <p class="c-eyebrow-plain">${esc(ch.course || "")}</p>
        <h1 class="c-h1">${esc(ch.title)}</h1>
        <div class="c-empty"><div class="c-empty-ico">✎</div><p><b>This lesson is coming soon.</b> It's still being written and checked. Meanwhile, pick another chapter from <a href="#/courses">Subjects</a>.</p></div>
        ${dev(h`<section class="c-panel" style="margin-top:18px"><h2 class="c-sec">Mentor: reported gaps</h2>
          <p>${esc(ch.notReadyReason || "")}</p>
          <ul class="c-outcomes">
            ${(ch.missing || []).map((m) => `<li>Missing file: <code>${esc(m)}</code></li>`).join("")}
            ${(ch.incompatibleFields || []).map((m) => `<li>${esc(m)}</li>`).join("")}
          </ul>
          <p class="c-fine">Source folder <code>${esc(ch.sourceFolder || "")}</code>.</p></section>`)}
      </main>`;
      announce(ch.title + " coming soon");
      return focusStage();
    }

    const pr = chapterProgress(ch);
    const ni = nextUnitIndex(ch);
    const done = chapterDone(ch);
    const ps = practiceStats(ch);
    const cov = ch.coverage || (window.CoursePremium ? CoursePremium.coverage(id) : null);

    const path = (ch.sections || []).map((ml, i) => {
      const isDone = isUnderstood(ml.id);
      const isNext = !done && i === ni;
      const pics = (ml.photos || []).length + (ml.svgs || []).length;
      return h`
      <li>
        <a class="c-unit ${isDone ? "done" : ""} ${isNext ? "next" : ""}" href="#/learn/${ch.id}/${i}">
          <span class="c-dot ${isDone ? "done" : (isNext ? "now" : "")}" aria-hidden="true">${isDone ? "✓" : i + 1}</span>
          <span class="c-unit-main"><b>${esc(ml.title)}</b>${ml.subtitle ? `<small>${esc(ml.subtitle)}</small>` : ""}</span>
          <span class="c-unit-meta">${pics ? `<span class="c-pic" title="Has pictures or diagrams">▣</span>` : ""}${unitMinutes(ml)} min</span>
        </a>
      </li>`;
    }).join("");

    app.innerHTML = h`
    ${topbar(ch.title, "#/courses")}
    ${chapterTabs(ch, "learn")}
    <main id="stage" class="c-wrap" tabindex="-1">
      ${chapterHeader(ch)}

      <section class="c-progress-card">
        <div class="c-pc-top"><b>${done ? "All " + pr.total + " units understood" : pr.done + " of " + pr.total + " units understood"}</b>${ps.answered ? `<span class="c-fine">MCQs: ${ps.right}/${ps.answered} right</span>` : ""}</div>
        <div class="c-bar"><span style="width:${pr.pct}%"></span></div>
        <div class="c-hero-a">
          ${done
            ? (studioCount(ch)
              ? `<a class="c-btn gold" href="#/studio/${ch.id}">Worked examples</a><a class="c-btn ghost" href="#/practice/${ch.id}">Practise MCQs</a><a class="c-btn ghost" href="#/revise/${ch.id}">One-page revision</a>`
              : `<a class="c-btn gold" href="#/practice/${ch.id}">Practise MCQs</a><a class="c-btn ghost" href="#/revise/${ch.id}">One-page revision</a>`)
            : `<a class="c-btn gold" href="#/learn/${ch.id}/${ni}">${pr.done ? "Continue unit " + (ni + 1) : "Start unit 1"}</a>`}
        </div>
      </section>

      <h2 class="c-sec">Units</h2>
      <ol class="c-units">${path}</ol>

      ${(ch.outcomes || []).length ? h`
      <details class="c-details">
        <summary>What you'll be able to do</summary>
        <ul class="c-outcomes">${ch.outcomes.map((o) => `<li>${esc(o)}</li>`).join("")}</ul>
      </details>` : ""}
      ${studioCount(ch) ? `<p class="c-fine">After the units: <a href="#/studio/${ch.id}">${studioCount(ch)} worked examples, step by step →</a> then MCQ practice.</p>` : ""}

      ${cov ? dev(h`
      <section class="c-note-panel">
        <h3>Mentor: adapter coverage</h3>
        <p>${cov.sectionCount} sections · ${cov.questionCount} questions · ${cov.svgCount} SVG · ${cov.photoCount} photos · ${cov.mnemonicCount} mnemonics · ${cov.authenticPyqRefCount} PYQ refs.</p>
        <p class="c-fine">Unmapped: ${cov.unmapped.length}. Schema: ${esc(cov.schema || "")}.</p>
      </section>`) : ""}
    </main>`;
    announce(ch.title + " overview");
    focusStage();
  }

  /* ======================================================================
     SCREEN C — FOCUSED LEARNING PLAYER
     ====================================================================== */
  function screenLearn(id, stepIdx) {
    const flow = CD.learnFlow(id);
    const ch = flow.chapter;
    if (!ch) return notFound();
    const steps = flow.steps;
    if (!steps.length) return notFound();
    let i = Math.max(0, Math.min(stepIdx | 0, steps.length - 1));
    const step = steps[i];
    savePos(ch.id, i, step.section ? step.section.id : step.mlKey);
    if (step.type === "premium-section" && step.section) markViewed(step.section.id, step.section.hash);

    const outline = flow.microLessons.map((ml, mi) => {
      const items = steps.map((s, si) => ({ s, si })).filter((x) => x.s.mlIndex === mi);
      const start = items[0] ? items[0].si : mi;
      const secId = items[0] && items[0].s.section ? items[0].s.section.id : ml.id;
      const done = ch.playable ? isUnderstood(secId) : false;
      return h`<a class="c-ol-step ${start === i ? "active" : ""} ${done ? "done" : ""}" href="#/learn/${ch.id}/${start}"${start === i ? ' aria-current="step"' : ""}><span class="c-ol-n" aria-hidden="true">${done ? "✓" : mi + 1}</span><span>${esc(ml.title)}</span></a>`;
    }).join("");

    const sec = step.type === "premium-section" ? step.section : null;
    const understood = sec ? isUnderstood(sec.id) : false;
    const last = i === steps.length - 1;
    const prefs = prefsGet();
    const nextLabel = last
      ? (studioCount(ch) ? "Got it · worked examples →" : (ch.hasOriginalPractice ? "Got it · practise MCQs →" : "Got it · back to chapter →"))
      : (understood ? "Next unit →" : "Got it · next unit →");

    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "learn")}
    <div class="c-player">
      <button class="c-ol-toggle" id="olToggle" aria-expanded="false" aria-controls="outline">☰ Units</button>
      <nav class="c-outline" id="outline" aria-label="Units in this chapter">${outline}</nav>
      <main id="stage" class="c-stage" tabindex="-1">
        ${previewBanner(ch)}
        <div class="c-stage-top">
          <span class="c-step-count"><b>Unit ${i + 1} of ${steps.length}</b>${sec ? " · about " + unitMinutes(sec) + " min" : ""}</span>
          ${sec && sec.te ? h`<div class="c-lang" role="group" aria-label="Explanation language">
            <button type="button" data-te="0" aria-pressed="${prefs.showTelugu ? "false" : "true"}">English</button>
            <button type="button" data-te="1" aria-pressed="${prefs.showTelugu ? "true" : "false"}" lang="te">+ తెలుగు</button>
          </div>` : ""}
        </div>
        <div class="c-progress-line"><span style="width:${Math.round(((i + 1) / steps.length) * 100)}%"></span></div>

        ${sec ? renderPremium(ch, sec) : (step.authored ? renderBlock(step) : renderPending(step, ch))}

        ${sec ? quickCheckHtml(ch, sec) : ""}

        ${dev(((ch.playable && sec) ? (sec.authenticPyqRefs || []) : []).length ? h`
        <a class="c-pyq-link" href="#/pyq/${ch.id}/${encodeURIComponent(sec.authenticPyqRefs[0].ref)}">
          <b>Mentor: ${sec.authenticPyqRefs.length} PYQ reference(s) map to this unit.</b><span>Open →</span>
        </a>` : "")}

        <div class="c-learn-bar">
          <button class="c-page-btn" id="prevStep" ${i === 0 ? "disabled" : ""}>← Previous</button>
          ${sec && understood ? `<button class="c-linkbtn" id="undoCp" type="button" title="Mark this unit as not understood">✓ Understood · undo</button>` : ""}
          <button class="c-page-btn primary" id="nextStep">${nextLabel}</button>
        </div>
      </main>
    </div>`;

    app.querySelectorAll(".tb table").forEach((table) => {
      if (table.closest(".c-table-scroll")) return;
      const region = document.createElement("div");
      region.className = "c-table-scroll";
      region.setAttribute("role", "region");
      region.setAttribute("tabindex", "0");
      region.setAttribute("aria-label", "Scrollable lesson table; swipe horizontally to view all columns");
      table.parentNode.insertBefore(region, table);
      region.appendChild(table);
    });

    if (sec) initAudioTeacher(ch, sec);
    const go = (n) => { if (steps[n]) location.hash = "#/learn/" + ch.id + "/" + n; };
    byId("prevStep") && (byId("prevStep").onclick = () => go(i - 1));
    byId("nextStep").onclick = () => {
      if (sec && !isUnderstood(sec.id)) markUnderstood(sec.id, sec.hash, true);
      if (!last) return go(i + 1);
      location.hash = studioCount(ch) ? "#/studio/" + ch.id : (ch.hasOriginalPractice ? "#/practice/" + ch.id : "#/chapter/" + ch.id);
    };
    const undo = byId("undoCp");
    if (undo) undo.onclick = () => { markUnderstood(sec.id, sec.hash, false); screenLearn(id, i); };
    app.querySelectorAll(".c-lang button").forEach((b) => b.onclick = () => {
      const p = prefsGet(); p.showTelugu = b.dataset.te === "1"; prefsSet(p);
      app.querySelectorAll(".c-lang button").forEach((x) => x.setAttribute("aria-pressed", x === b ? "true" : "false"));
    });
    bindQuickCheck(ch, sec);
    const ot = byId("olToggle");
    if (ot) ot.onclick = () => { const o = byId("outline"); const open = o.classList.toggle("open"); ot.setAttribute("aria-expanded", open ? "true" : "false"); };
    keyNav(go, i);
    announce((step.title || step.mlTitle) + ", unit " + (i + 1) + " of " + steps.length);
    focusStage();
  }

  /* Quick check: this unit's own tagged MCQs, answered in place. Answers are
     the same records MCQ Practice uses, so nothing is counted twice. */
  function quickCheckPool(sec) { return (sec && sec.originalPractice ? sec.originalPractice : []).slice(0, 3); }
  function quickCheckHtml(ch, sec) {
    const pool = quickCheckPool(sec);
    if (!pool.length) return "";
    return h`<section class="c-qc" aria-label="Quick check">
      <h2 class="c-card-h">Quick check <span class="c-fine">${pool.length} question${pool.length === 1 ? "" : "s"} from this unit</span></h2>
      ${pool.map((q, n) => `<div class="c-qc-item" id="qc-${n}">${quickItemHtml(ch, q, n)}</div>`).join("")}
    </section>`;
  }
  function quickItemHtml(ch, q, n) {
    const rec = practiceRecord(q.ref);
    const opts = q.options.map((o, oi) => {
      let cls = "";
      if (rec) { if (oi === q.answer) cls = "correct"; else if (oi === rec.chosen) cls = "wrong"; }
      return `<button class="c-opt ${cls}" data-qc="${n}" data-oi="${oi}" ${rec ? "disabled" : ""} aria-pressed="${rec && rec.chosen === oi ? "true" : "false"}"><span class="c-opt-k">${optionLetter(oi)}</span><span>${esc(o)}</span>${rec && oi === q.answer ? '<span class="sr-only"> (correct answer)</span>' : ""}${rec && cls === "wrong" ? '<span class="sr-only"> (your answer, wrong)</span>' : ""}</button>`;
    }).join("");
    return h`<p class="c-qc-q"><b>${n + 1}.</b> ${esc(q.q)}</p>
      <div class="c-opts">${opts}</div>
      ${rec ? h`<div class="c-explain ${rec.correct ? "ok" : "no"}" role="status">
        <b>${rec.correct ? "Correct." : "Not quite."}</b> Answer: <b>${optionLetter(q.answer)}. ${esc(q.options[q.answer])}</b>
        ${explHtml(q, rec.chosen)}
        ${q.telugu ? `<p lang="te" class="tb-te-inline">${esc(q.telugu)}</p>` : ""}
      </div>` : ""}`;
  }
  function bindQuickCheck(ch, sec) {
    const pool = quickCheckPool(sec);
    app.querySelectorAll(".c-qc .c-opt[data-qc]").forEach((b) => b.onclick = () => {
      const n = parseInt(b.dataset.qc, 10), oi = parseInt(b.dataset.oi, 10);
      const q = pool[n];
      if (!q || practiceRecord(q.ref)) return;
      savePracticeAnswer(q.ref, oi, oi === q.answer);
      if (oi !== q.answer) logMistake({ ref: q.ref, chapterId: ch.id, kind: "Practice", mode: "practice", q: q.q, at: Date.now() });
      else clearMistake(q.ref);
      const box = byId("qc-" + n);
      if (box) { box.innerHTML = quickItemHtml(ch, q, n); bindQuickCheck(ch, sec); }
      announce(oi === q.answer ? "Correct" : "Not quite. The answer is " + optionLetter(q.answer));
    });
  }


  function renderPremium(ch, sec) {
    const photo = (sec.photos || []).filter((v) => !v.placedInBody).map(renderPhoto).join("");
    const svg = (sec.svgs || []).filter((v) => !v.placedInBody).map(renderSvg).join("");
    const rows = (sec.rows && sec.rows.length) ? h`
      <section class="tb tb-table" aria-label="Comparison">
        <div class="tb-tag">Compare</div>
        <table class="rev"><thead><tr><th>Idea</th><th>What it actually means</th></tr></thead>
        <tbody>${sec.rows.map((r) => `<tr><th>${esc(r[0])}</th><td>${esc(r[1] || "")}</td></tr>`).join("")}</tbody></table>
      </section>` : "";
    /* Telugu is always rendered; the English / తెలుగు switch shows or hides it. */
    const te = sec.te ? h`
      <aside class="tb tb-te" lang="te">
        <div class="tb-tag">తెలుగులో</div>
        <p>${esc(sec.te)}</p>
      </aside>` : "";
    /* "In short": 3-4 plain bullets of what to know (field `summary`); older chapters fall back to the one-line revision. */
    const sumList = Array.isArray(sec.summary) ? sec.summary.filter((x) => String(x || "").trim()) : [];
    const oneLine = sumList.length
      ? h`<div class="c-oneline c-insum"><b>In short</b><ul>${sumList.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>`
      : (sec.revision ? h`<div class="c-oneline"><b>In one line</b><p>${esc(sec.revision)}</p></div>` : "");
    const trap = sec.trap ? h`<section class="tb tb-trap"><div class="tb-tag">Exam trap</div><p>${esc(sec.trap)}</p></section>` : "";
    const worked = sec.worked ? h`<section class="tb tb-worked"><div class="tb-tag">Worked example</div>${workedHtml(sec.worked)}</section>` : "";
    /* "Check yourself": the unit's own question, answer hidden until the student has thought. */
    const tryq = sec.tryq ? h`
      <section class="tb tb-tryq">
        <div class="tb-tag">Check yourself</div>
        <p class="tb-tryq-q">${esc(sec.tryq)}</p>
        ${sec.answer ? `<details class="tb-tryq-a"><summary>Think first, then show the answer</summary><p>${esc(sec.answer)}</p></details>` : ""}
      </section>` : "";
    const mem = renderMnemonic(sec.mnemonic) + (sec.extraMnemonic ? renderMnemonic(sec.extraMnemonic) : "");
    const repair = sec.repair ? h`<section class="tb tb-recall"><div class="tb-tag">Fix a common mistake</div><p>${esc(sec.repair)}</p></section>` : "";
    const audioEntry = (window.AudioTeacher && AudioTeacher.forSection(ch.id, sec.id)) ? renderAudioTeacherEntry(ch, sec) : "";

    return h`
    <article class="tb tb-premium">
      <h1 class="tb-title">${esc(sec.title)}</h1>
      ${sec.subtitle ? `<p class="c-objective">${esc(sec.subtitle)}</p>` : ""}
      ${oneLine}
      ${te}
      ${audioEntry}
      ${photo}
      ${svg}
      <div class="tb-body authored-html">${sec.body}</div>
      ${rows}
      ${mem}
      ${trap}
      ${worked}
      ${tryq}
      ${repair}
      ${dev(`<p class="c-fine prov">Stable id ${esc(sec.conceptId)} · ${esc(sec.sourcePath || "")} · hash ${esc(sec.hash)}</p>`)}
    </article>`;
  }

  /* ======================================================================
     AUDIO TEACHER (AUDIO-002) — compact player entry, one prototype lesson.
     Marking a lesson "listened" never marks the section/chapter complete:
     completedListens is informational only, read by nothing else here.
     ====================================================================== */
  function renderAudioTeacherEntry(ch, sec) {
    return h`
    <section class="tb tb-audio" id="audioTeacher" data-chapter="${esc(ch.id)}" data-section="${esc(sec.id)}">
      <div class="tb-tag">🎧 Audio Teacher</div>
      <p class="c-audio-sub">Learn by listening, with Telugu explanations</p>
      <div class="c-audio-head">
        <h3 class="c-audio-lesson" id="audioLessonTitle">Lesson 01 — Loading…</h3>
        <span class="c-chip-btn disabled">English + Telugu</span>
      </div>
      <p class="c-audio-status" id="audioStatus">Checking for generated audio…</p>
      <audio id="audioElement" preload="none" hidden></audio>
      <div class="c-audio-controls" id="audioControls" hidden>
        <button class="c-audio-btn" id="audioRewind" type="button" title="Rewind 10 seconds">⏪ 10s</button>
        <button class="c-audio-btn primary" id="audioPlay" type="button">▶ Play</button>
        <input type="range" id="audioSeek" class="c-audio-seek" min="0" max="1000" value="0" step="1" aria-label="Seek">
        <span class="c-audio-time" id="audioTime">0:00 / 0:00</span>
        <select class="c-audio-speed" id="audioSpeed" aria-label="Playback speed">
          <option value="0.75">Speed 0.75×</option>
          <option value="1" selected>Speed 1×</option>
          <option value="1.25">Speed 1.25×</option>
          <option value="1.5">Speed 1.5×</option>
        </select>
        <a class="c-chip-btn" id="audioDownload" hidden download>Download for offline</a>
      </div>
      <div class="c-audio-sample" id="audioSample" hidden>
        <p class="c-audio-sample-tag">🔊 Real voice-quality sample — Sarvam AI (Bulbul v3), English + Telugu. Covers only part of the script, not the full lesson.</p>
        <audio id="audioSampleElement" preload="none" hidden></audio>
        <div class="c-audio-controls">
          <button class="c-audio-btn" id="audioSampleRewind" type="button" title="Rewind 10 seconds">⏪ 10s</button>
          <button class="c-audio-btn primary" id="audioSamplePlay" type="button">▶ Play sample</button>
          <input type="range" id="audioSampleSeek" class="c-audio-seek" min="0" max="1000" value="0" step="1" aria-label="Seek sample">
          <span class="c-audio-time" id="audioSampleTime">0:00 / 0:00</span>
          <select class="c-audio-speed" id="audioSampleSpeed" aria-label="Sample playback speed">
            <option value="0.75">Speed 0.75×</option>
            <option value="1" selected>Speed 1×</option>
            <option value="1.25">Speed 1.25×</option>
            <option value="1.5">Speed 1.5×</option>
          </select>
          <a class="c-chip-btn" id="audioSampleDownload" download>Download for offline</a>
        </div>
      </div>
      <label class="c-audio-readalong"><input type="checkbox" id="audioReadAlong" checked> Read along while listening</label>
      <div class="c-audio-transcript" id="audioTranscript" hidden></div>
    </section>`;
  }

  function fmtTime(s) {
    if (!isFinite(s) || s < 0) s = 0;
    const m = Math.floor(s / 60), r = Math.floor(s % 60);
    return m + ":" + String(r).padStart(2, "0");
  }

  /* Wires one real <audio> element to a set of controls. Shared by the
     (still-empty) full-lesson player and the real voice-quality sample
     player, so the control logic is identical and genuinely functional
     in both places rather than written twice. trackProgress is false for
     the sample (it's a partial excerpt, not the lesson — no lessonId to
     attribute resume/completedListens state to). */
  function wireAudioControls(audioEl, ids, url, lessonId) {
    const playBtn = byId(ids.play), rewindBtn = byId(ids.rewind), seek = byId(ids.seek),
      timeEl = byId(ids.time), speedSel = byId(ids.speed), downloadLink = byId(ids.download),
      controls = ids.controls ? byId(ids.controls) : null;

    audioEl.src = url;
    audioEl.hidden = false;
    if (controls) controls.hidden = false;
    downloadLink.href = url;
    downloadLink.hidden = false;

    const progress = lessonId ? AudioTeacher.progressGet(lessonId) : { playbackSpeed: 1, lastPositionSeconds: 0 };
    speedSel.value = String(progress.playbackSpeed || 1);
    audioEl.playbackRate = progress.playbackSpeed || 1;

    let seeking = false;
    audioEl.addEventListener("loadedmetadata", () => {
      if (progress.lastPositionSeconds > 0 && progress.lastPositionSeconds < audioEl.duration) {
        audioEl.currentTime = progress.lastPositionSeconds;
      }
      timeEl.textContent = fmtTime(audioEl.currentTime) + " / " + fmtTime(audioEl.duration);
    });
    audioEl.addEventListener("timeupdate", () => {
      if (!seeking && audioEl.duration) seek.value = String((audioEl.currentTime / audioEl.duration) * 1000);
      timeEl.textContent = fmtTime(audioEl.currentTime) + " / " + fmtTime(audioEl.duration || 0);
      if (lessonId) {
        const p = AudioTeacher.progressGet(lessonId);
        p.lastPositionSeconds = audioEl.currentTime;
        AudioTeacher.progressSet(lessonId, p);
      }
    });
    audioEl.addEventListener("ended", () => {
      if (lessonId) {
        const p = AudioTeacher.progressGet(lessonId);
        p.completedListens = (p.completedListens || 0) + 1;
        p.lastListenedAt = Date.now();
        p.lastPositionSeconds = 0;
        AudioTeacher.progressSet(lessonId, p);
      }
      playBtn.textContent = ids.playLabel || "▶ Play";
    });

    playBtn.onclick = () => {
      if (audioEl.paused) { audioEl.play(); playBtn.textContent = "⏸ Pause"; }
      else { audioEl.pause(); playBtn.textContent = ids.playLabel || "▶ Play"; }
    };
    rewindBtn.onclick = () => { audioEl.currentTime = Math.max(0, audioEl.currentTime - 10); };
    seek.addEventListener("input", () => {
      seeking = true;
      if (audioEl.duration) audioEl.currentTime = (parseFloat(seek.value) / 1000) * audioEl.duration;
    });
    seek.addEventListener("change", () => { seeking = false; });
    speedSel.onchange = () => {
      const rate = parseFloat(speedSel.value) || 1;
      audioEl.playbackRate = rate;
      if (lessonId) {
        const p = AudioTeacher.progressGet(lessonId);
        p.playbackSpeed = rate;
        AudioTeacher.progressSet(lessonId, p);
      }
    };
  }

  function initAudioTeacher(ch, sec) {
    const root = byId("audioTeacher");
    if (!root || !window.AudioTeacher) return;
    const chapterId = root.dataset.chapter, sectionId = root.dataset.section;
    const lessonId = "audio." + chapterId + "." + sectionId;
    const statusEl = byId("audioStatus");
    const titleEl = byId("audioLessonTitle");
    const transcriptEl = byId("audioTranscript");
    const readAlong = byId("audioReadAlong");

    AudioTeacher.load(chapterId, sectionId).then((data) => {
      if (!root.isConnected) return; /* learner navigated away before this resolved */
      if (!data) { statusEl.textContent = "Audio Teacher data could not be loaded for this lesson."; return; }
      const { definition, script, audioUrl, sampleUrl } = data;
      titleEl.textContent = "Lesson " + String(definition.lessonNumber || 1).padStart(2, "0") + " — " + definition.title;

      const renderSegment = (seg) => h`<p class="c-audio-seg ${seg.language === "te-IN" ? "te" : ""}" data-order="${seg.order}" ${seg.language === "te-IN" ? 'lang="te"' : ""}>${esc(seg.text)}</p>`;
      transcriptEl.innerHTML = (script.segments || []).map(renderSegment).join("");

      const toggleTranscript = () => { transcriptEl.hidden = !readAlong.checked; };
      readAlong.onchange = toggleTranscript;
      toggleTranscript();

      if (sampleUrl) {
        const sampleBlock = byId("audioSample");
        sampleBlock.hidden = false;
        wireAudioControls(byId("audioSampleElement"), {
          play: "audioSamplePlay", rewind: "audioSampleRewind", seek: "audioSampleSeek",
          time: "audioSampleTime", speed: "audioSampleSpeed", download: "audioSampleDownload",
          playLabel: "▶ Play sample",
        }, sampleUrl, null);
      }

      if (!audioUrl) {
        statusEl.textContent = "Audio not generated yet for the full lesson. Read the lesson script below while the voice track is pending.";
        statusEl.classList.add("pending");
        return;
      }

      /* Real full-lesson audio exists — wire the actual <audio> element.
         Nothing here is simulated: every control acts on a genuine
         HTMLMediaElement. */
      statusEl.textContent = "";
      statusEl.hidden = true;
      wireAudioControls(byId("audioElement"), {
        play: "audioPlay", rewind: "audioRewind", seek: "audioSeek",
        time: "audioTime", speed: "audioSpeed", download: "audioDownload", controls: "audioControls",
      }, audioUrl, lessonId);
    });
  }

  function renderPhoto(v) {
    return h`<figure class="c-photo">
      <img src="${esc(v.src)}" alt="${esc(v.title)}" loading="lazy">
      <figcaption>${esc(v.caption)}${v.attribution ? ` <span class="c-attr">${esc(v.attribution)}</span>` : ""}${v.sourceUrl ? ` <a href="${esc(v.sourceUrl)}" target="_blank" rel="noopener">Source</a>` : ""}</figcaption>
    </figure>`;
  }
  function renderSvg(v) {
    return h`<figure class="c-visual">
      <div class="c-svg-scroll" tabindex="0" role="region" aria-label="${esc(v.title)}">
        <img src="${esc(v.src)}" alt="${esc(v.desc || v.title)}">
      </div>
      <figcaption>${esc(v.caption)}</figcaption>
    </figure>`;
  }
  function renderMnemonic(m) {
    if (!m) return "";
    /* Two schemas: legacy {code,title,phrase,breakdown,telugu,limitation} and the
       student-bar one {id,unitId,title,hook,parts,use,te,limit}. */
    const bits = (m.parts || m.breakdown || []).map((b) => `<li>${esc(b)}</li>`).join("");
    const tel = m.te || m.telugu;
    const lim = m.limit || m.limitation;
    return h`<section class="tb tb-mnemonic">
      <div class="tb-tag">Memory aid${m.code ? ` · ${esc(m.code)}` : ""}</div>
      ${m.title ? `<h3>${esc(m.title)}</h3>` : ""}
      <p class="c-phrase">${esc(m.hook || m.phrase)}</p>
      <ul>${bits}</ul>
      ${m.use ? `<p><b>In the exam:</b> ${esc(m.use)}</p>` : ""}
      ${tel ? `<p lang="te">${esc(tel)}</p>` : ""}
      ${lim ? `<p class="c-fine"><b>Limit:</b> ${esc(lim)}</p>` : ""}
    </section>`;
  }

  function renderBlock(step) {
    if (step.type === "timeline") {
      const items = (step.items || []).map((html, n) => `<li><span class="tl-dot">${n + 1}</span><div>${html}</div></li>`).join("");
      return h`<div class="tb tb-timeline"><div class="tb-tag">Timeline</div><h2 class="tb-title">${esc(step.title)}</h2><ol class="tl">${items}</ol></div>`;
    }
    if (step.type === "table") return h`<div class="tb tb-table"><div class="tb-tag">Compare</div><h2 class="tb-title">${esc(step.title)}</h2>${step.html}</div>`;
    if (step.type === "trap") return h`<div class="tb tb-trap"><div class="tb-tag">Exam trap</div><h2 class="tb-title">${esc(step.title)}</h2>${step.html}</div>`;
    if (step.type === "recall") return h`<div class="tb tb-recall"><div class="tb-tag">Remember</div><h2 class="tb-title">${esc(step.title)}</h2>${step.html}</div>`;
    if (step.type === "note") return h`<div class="tb tb-note"><div class="tb-tag">Key note</div><h2 class="tb-title">${esc(step.title)}</h2>${step.html}</div>`;
    return h`<div class="tb tb-narrative"><h2 class="tb-title">${esc(step.title)}</h2>${step.html}</div>`;
  }

  function renderPending(step, ch) {
    return h`
    <div class="c-pending">
      <div class="c-pending-ico">✎</div>
      <h2>Coming soon</h2>
      <p><b>${esc((ch && ch.title) || step.mlTitle)}</b> is still being written and checked.</p>
      ${dev(`<p class="c-fine">${esc((step && step.notReadyReason) || (ch && ch.notReadyReason) || "")}</p>`)}
    </div>`;
  }

  /* ======================================================================
     SCREEN D — WORKED EXAMPLE STUDIO
     ====================================================================== */
  function screenStudio(id, idx) {
    const ch = CD.chapter(id);
    if (!ch || !ch.getWorked) return notFound();
    const pool = ch.getWorked();
    if (!pool.length) return notFound();
    let i = Math.max(0, Math.min((idx | 0), pool.length - 1));
    const w = pool[i];
    /* Stage 0: problem only · 1: method shown · 2: full working shown. */
    const stageKey = sk("studio") + "::" + id + "::" + i;
    const stage = Math.max(0, Math.min(2, parseInt(sessionStorage.getItem(stageKey) || "0", 10) || 0));
    const doneKey = sk("studio_done") + "::" + id;
    let done = [];
    try { done = JSON.parse(localStorage.getItem(doneKey) || "[]"); } catch (e) { done = []; }
    const finalStage = w.structured ? 2 : (w.fromUnit ? 1 : 0);
    if (stage >= finalStage && done.indexOf(i) < 0) { done.push(i); localStorage.setItem(doneKey, JSON.stringify(done)); }

    /* Break a long calculation into readable lines at sentence ends (not inside decimals). */
    /* No regex lookbehind: Safari before 16.4 cannot parse it and would drop this whole file. */
    const lines = (t) => String(t || "").replace(/([.;])\s+(?=[A-Z₹(ఀ-౿])/g, "$1\n").split("\n").map((s) => s.trim()).filter(Boolean);
    const block = (title, body, cls) => body ? `<section class="c-studio-card ${cls || ""}"><h3>${title}</h3>${body}</section>` : "";
    const para = (t) => t ? `<p>${esc(t)}</p>` : "";

    const strip = pool.map((x, n) => {
      const isDone = done.indexOf(n) >= 0;
      return `<a class="c-we-chip${n === i ? " on" : ""}${isDone ? " done" : ""}" href="#/studio/${ch.id}/${n}"
        aria-label="Example ${n + 1}${x.title ? ": " + esc(x.title) : ""}${isDone ? " (worked through)" : ""}"${n === i ? ' aria-current="step"' : ""}>${isDone ? "✓" : n + 1}</a>`;
    }).join("");

    let body;
    if (w.structured) {
      const problem = `
        <section class="c-studio-card given">
          <h3>The problem</h3>
          <p class="c-we-row"><span class="c-we-k">Given</span><span>${esc(w.given)}</span></p>
          ${w.required ? `<p class="c-we-row"><span class="c-we-k">Find</span><span><b>${esc(w.required)}</b></span></p>` : ""}
        </section>`;
      const method = stage >= 1
        ? block("Step 1 · Spot the type and the formula",
            para(w.classify && "Type: " + w.classify) +
            (w.formula ? `<p class="c-formula">${esc(w.formula)}</p>` : "") +
            (w.why ? `<p class="c-we-why"><b>Why this formula:</b> ${esc(w.why)}</p>` : ""))
        : `<section class="c-studio-card c-we-try">
             <h3>Step 1 · Think before you look</h3>
             <p>What type of problem is this, and which formula fits? Decide in your head, or on paper.</p>
             <button class="c-btn gold" id="weNext">Show the method</button>
           </section>`;
      const working = stage >= 2
        ? block("Step 2 · Full working",
            `<ol class="c-worksteps">${lines(w.calculation).map((s) => `<li>${esc(s)}</li>`).join("")}</ol>` +
            (w.check ? `<p class="c-answer"><b>Check:</b> ${esc(w.check)}</p>` : ""))
        : stage === 1
          ? `<section class="c-studio-card c-we-try">
               <h3>Step 2 · Now calculate it yourself</h3>
               <p>Use the formula above and work out the answer before you check.</p>
               <button class="c-btn gold" id="weNext">Show the full working</button>
             </section>`
          : "";
      const after = stage >= 2 ? [
        block("Fast exam method", para(w.fast), "fast"),
        block("Exam trap", para(w.trap), "warnish"),
        ...w.extras.map((x) => block(esc(x.label), para(x.text))),
        w.telugu ? `<section class="c-studio-card te"><h3>తెలుగులో</h3><p lang="te">${esc(w.telugu)}</p></section>` : "",
      ].join("") : "";
      body = problem + method + working + after;
    } else if (w.fromUnit) {
      /* Built from a lesson unit: its own question, its answer, then the unit's worked example. */
      const unitLink = `<p class="c-fine"><a href="#/learn/${ch.id}/${w.sectionIndex}">Read the unit: ${esc(w.title)} →</a></p>`;
      const ask = w.question
        ? `<section class="c-studio-card given"><h3>The question</h3><p class="c-given">${esc(w.question)}</p></section>`
        : "";
      const reveal = stage >= 1
        ? (w.answerText ? block("Answer", para(w.answerText), "fast") : "") +
          block("Worked example from this unit", workedHtml(w.worked)) +
          block("Exam trap", para(w.commonError), "warnish") +
          unitLink
        : `<section class="c-studio-card c-we-try">
             <h3>Think before you look</h3>
             <p>${w.question ? "Answer it in your head, or on paper, first." : "Recall what this unit says before you read the worked example."}</p>
             <button class="c-btn gold" id="weNext">${w.question ? "Show the answer and working" : "Show the worked example"}</button>
           </section>`;
      body = ask + reveal;
    } else {
      /* Older examples without labelled parts: show them whole rather than hide the question. */
      body = `<section class="c-studio-card"><div class="tb-body authored-html">${w.html || ""}</div></section>`;
    }

    const isLast = i === pool.length - 1;
    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "study")}
    <main id="stage" class="c-wrap narrow" tabindex="-1">
      <p class="c-eyebrow">WORKED EXAMPLES · ${done.length} of ${pool.length} worked through</p>
      <h1 class="c-h2 c-we-title"><span class="c-dim">Example ${i + 1}.</span> ${esc(w.title || "Worked example")}</h1>
      <nav class="c-we-strip" aria-label="All worked examples">${strip}</nav>
      ${body}
      ${dev(`<p class="c-fine prov">Source: ${esc(w.provenance ? w.provenance.source : "")}</p>`)}
      <div class="c-pager">
        <button class="c-page-btn" id="prevEx" ${i === 0 ? "disabled" : ""}>← Previous</button>
        ${isLast
          ? `<a class="c-page-btn primary" href="#/practice/${ch.id}">Practise MCQs →</a>`
          : `<button class="c-page-btn primary" id="nextEx">Next example →</button>`}
      </div>
    </main>`;
    const go = (n) => { if (pool[n]) location.hash = "#/studio/" + ch.id + "/" + n; };
    byId("prevEx") && (byId("prevEx").onclick = () => go(i - 1));
    byId("nextEx") && (byId("nextEx").onclick = () => go(i + 1));
    const nx = byId("weNext");
    if (nx) nx.onclick = () => {
      sessionStorage.setItem(stageKey, String(stage + 1));
      screenStudio(id, i);
      const cards = document.querySelectorAll("#stage .c-studio-card");
      const target = cards[stage + 1];
      if (target) { target.setAttribute("tabindex", "-1"); target.focus({ preventScroll: true }); target.scrollIntoView({ block: "start", behavior: "smooth" }); }
    };
    keyNav(go, i);
    announce("Worked example " + (i + 1) + (stage ? ", step " + stage + " shown" : ""));
    if (!nx || stage === 0) focusStage();
  }

  /* ======================================================================
     SCREEN E — AUTHENTIC PYQ LIBRARY
     ====================================================================== */
  function screenPYQ(id, token) {
    const ch = CD.chapter(id);
    if (!ch) return notFound();
    /* Students only see past-paper questions they can actually answer;
       reference-only items (no question text/options) stay in the mentor view. */
    const pyqs = isDev() ? (ch.getPYQs ? ch.getPYQs() : []) : answerablePyqs(ch);
    if (!pyqs.length) {
      app.innerHTML = h`${topbar(ch.title, "#/chapter/" + ch.id)}
      ${chapterTabs(ch, "pyq")}
      <main id="stage" class="c-wrap" tabindex="-1">
        <h1 class="c-h1">Past exam questions coming soon</h1>
        <p class="c-lead">Previous-year APPSC questions for this chapter are being added. Until then, practise with the chapter's MCQs.</p>
        <a class="c-btn gold" href="#/practice/${ch.id}">Practise MCQs</a>
      </main>`;
      return focusStage();
    }

    if (token != null && token !== "") {
      const found = CD.findPyqItem(ch, decodeURIComponent(token));
      if (found.item) return pyqDetail(ch, found.item, found.index);
    }

    const rows = pyqs.map((p) => h`
      <a class="c-pyq-row" href="#/pyq/${ch.id}/${encodeURIComponent(p.ref)}">
        ${dev(`<span class="c-src-badge ${p.category}">${p.walkthroughOnly ? "Authentic · related walkthrough" : "Authentic · key-uncertain"}</span>`)}
        <b>${esc((p.q || p.concept).length > 160 ? (p.q || p.concept).slice(0, 160) + "…" : (p.q || p.concept))}</b>
        <small>${esc(p.provenance.exam)} ${p.provenance.stage} ${p.provenance.year} · ${esc(p.provenance.paper)} · ${esc(p.provenance.number)}</small>
      </a>`).join("");

    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "pyq")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <h1 class="c-h1">Past exam questions</h1>
      <p class="c-lead">Real questions from earlier APPSC papers that test this chapter.</p>
      ${dev(`<div class="c-legend"><span><i class="dot uncertain"></i> Authentic · key uncertain</span><span><i class="dot related"></i> Related authentic (walkthrough)</span></div>`)}
      <div class="c-pyq-list">${rows}</div>
    </main>`;
    announce("PYQ library");
    focusStage();
  }

  function pyqDetail(ch, p) {
    if ((p.walkthroughOnly || !p.options || !p.options.length) && !isDev()) {
      return screenPYQ(ch.id, null);
    }
    if (p.walkthroughOnly || !p.options || !p.options.length) {
      app.innerHTML = h`
      ${topbar(ch.title, "#/pyq/" + ch.id)}
      ${chapterTabs(ch, "pyq")}
      <main id="stage" class="c-wrap narrow" tabindex="-1">
        <div class="c-prov-card">
          <span class="c-src-badge authentic-related">Authentic · related walkthrough</span>
          <dl>
            <div><dt>Exam</dt><dd>${esc(p.provenance.exam)}</dd></div>
            <div><dt>Stage</dt><dd>${esc(p.provenance.stage)}</dd></div>
            <div><dt>Year</dt><dd>${p.provenance.year}</dd></div>
            <div><dt>Paper</dt><dd>${esc(p.provenance.paper)}</dd></div>
            <div><dt>Q.No</dt><dd>${esc(p.provenance.number)}</dd></div>
            <div><dt>Concept</dt><dd>${esc(p.concept)}</dd></div>
            <div><dt>Key status</dt><dd class="c-warn">${esc(p.provenance.keyStatus)}</dd></div>
          </dl>
        </div>
        <h1 class="c-q">${esc(p.concept)}</h1>
        <p>${esc(p.about || p.q)}</p>
        <p class="c-fine">Official options are not stored in this folder, so this item cannot be answered or scored here. Open the matching teaching unit instead of guessing.</p>
        <div class="c-pager">
          <a class="c-page-btn" href="#/pyq/${ch.id}">← All PYQs</a>
          ${p.sectionIndex != null ? `<a class="c-page-btn primary" href="#/learn/${ch.id}/${p.sectionIndex}">Open teaching unit →</a>` : ""}
        </div>
      </main>`;
      announce("PYQ walkthrough " + p.provenance.number);
      return focusStage();
    }

    const stateKey = sk("pyqans") + "::" + p.ref;
    const progress = progressGet();
    const chosen = progress.pyqAnswers && Object.prototype.hasOwnProperty.call(progress.pyqAnswers, p.ref)
      ? String(progress.pyqAnswers[p.ref]) : sessionStorage.getItem(stateKey);
    const submitted = chosen != null;
    const chosenI = submitted ? parseInt(chosen, 10) : null;
    const opts = p.options.map((o, oi) => {
      let cls = "";
      if (submitted) {
        if (oi === p.answer) cls = "correct";
        else if (oi === chosenI) cls = "wrong";
      }
      return `<button class="c-opt ${cls}" data-oi="${oi}" ${submitted ? "disabled" : ""}><span class="c-opt-k">${String.fromCharCode(65 + oi)}</span><span>${esc(o)}</span></button>`;
    }).join("");

    app.innerHTML = h`
    ${topbar(ch.title, "#/pyq/" + ch.id)}
    ${chapterTabs(ch, "pyq")}
    <main id="stage" class="c-wrap narrow" tabindex="-1">
      <p class="c-eyebrow-plain">Past exam · ${esc(String(p.provenance.exam).replace(/_/g, " "))} ${esc(p.provenance.year)}${p.provenance.paper ? " · " + esc(p.provenance.paper) : ""}${p.provenance.number ? " · " + esc(p.provenance.number) : ""}</p>
      ${dev(`<p class="c-fine prov">Key status: ${esc(p.provenance.keyStatus)}</p>`)}
      <h1 class="c-q">${esc(p.q)}</h1>
      <div class="c-opts" id="opts">${opts}</div>
      ${submitted ? h`
        <div class="c-explain">
          <b>${chosenI === p.answer ? "Correct." : "Not quite."}</b> Answer: <b>${optionLetter(p.answer)}. ${esc(p.options[p.answer] || "")}</b>
          ${p.explanation ? `<p>${esc(p.explanation)}</p>` : ""}
          ${p.sectionIndex != null ? `<a class="c-unit-link" href="#/learn/${ch.id}/${p.sectionIndex}">Study this in Unit ${p.sectionIndex + 1} →</a>` : ""}
        </div>
        <div class="c-pager"><a class="c-page-btn" href="#/pyq/${ch.id}">← All PYQs</a></div>`
        : `<div class="c-pager"><button class="c-page-btn primary" id="submitPyq" disabled>Submit answer</button></div>`}
    </main>`;

    if (!submitted) {
      let pick = null;
      Array.from(document.querySelectorAll("#opts .c-opt")).forEach((b) => {
        b.onclick = () => {
          pick = parseInt(b.dataset.oi, 10);
          document.querySelectorAll("#opts .c-opt").forEach((x) => x.classList.remove("picked"));
          b.classList.add("picked");
          byId("submitPyq").disabled = false;
        };
      });
      byId("submitPyq") && (byId("submitPyq").onclick = () => {
        if (pick == null) return;
        const next = progressGet();
        next.pyqAnswers = next.pyqAnswers || {};
        next.pyqAnswers[p.ref] = pick;
        progressSet(next);
        sessionStorage.removeItem(stateKey);
        if (pick !== p.answer) logMistake({ ref: p.ref, chapterId: ch.id, kind: "PYQ", mode: "pyq", q: p.q, at: Date.now() });
        else clearMistake(p.ref);
        pyqDetail(ch, p);
      });
    }
    announce("PYQ " + p.provenance.number);
    focusStage();
  }

  /* ======================================================================
     SCREEN F — INDEPENDENT PRACTICE
     ====================================================================== */
  function screenPractice(id, token) {
    const ch = CD.chapter(id);
    if (!ch) return notFound();
    const pool = (ch.hasOriginalPractice && ch.getPractice) ? ch.getPractice() : [];
    if (!pool.length) {
      app.innerHTML = h`${topbar(ch.title, "#/chapter/" + ch.id)}
      ${chapterTabs(ch, "mcq")}
      <main id="stage" class="c-wrap" tabindex="-1">
        <p class="c-eyebrow">MCQ PRACTICE</p>
        <h1 class="c-h1">No original practice pool for this chapter yet</h1>
        <p class="c-lead">Authentic PYQs live under <a href="#/pyq/${ch.id}">Previous Year Questions</a>. Nothing has been relabelled.</p>
      </main>`;
      return focusStage();
    }

    /* Concept tags stay on every question; the filter only narrows the view
       of the single chapter pool. It never splits or reorders the pool. */
    const concepts = [...new Set(pool.map((x) => x.concept).filter(Boolean))];
    const fKey = sk("pfilter::" + ch.id);
    let filter = "";
    try { filter = sessionStorage.getItem(fKey) || ""; } catch (e) { /* private mode */ }
    if (concepts.indexOf(filter) < 0) filter = "";
    const view = pool.map((x, n) => n).filter((n) => !filter || pool[n].concept === filter);

    let i;
    if (token == null || token === "") {
      /* Resume: open the first question still unanswered in this attempt. */
      const open = view.find((n) => !practiceRecord(pool[n].ref));
      i = open != null ? open : view[0];
    } else {
      const found = CD.findPracticeItem(ch, decodeURIComponent(token));
      i = found.index < 0 ? 0 : found.index;
    }
    const q = pool[i];
    const rec = practiceRecord(q.ref);
    const submitted = !!rec;
    const chosenI = submitted ? rec.chosen : null;
    const flags = flagsGet(ch.id);
    const answeredN = pool.filter((item) => practiceRecord(item.ref)).length;
    const unansweredN = pool.length - answeredN;
    const markedN = pool.filter((item) => flags.has(item.ref)).length;
    const nextN = view.find((n) => n > i);
    const prevN = view.filter((n) => n < i).pop();

    const nav = view.map((n) => {
      const item = pool[n];
      const r = practiceRecord(item.ref);
      const flagged = flags.has(item.ref);
      const state = r ? (r.correct ? "right" : "wrong") : "";
      return `<button class="c-nav-dot ${n === i ? "active" : ""} ${state} ${flagged ? "flagged" : ""}" data-n="${n}" aria-label="Question ${n + 1}${r ? (r.correct ? ", answered correctly" : ", answered wrongly") : ", not answered"}${flagged ? ", marked for review" : ""}"${n === i ? ' aria-current="true"' : ""}>${n + 1}</button>`;
    }).join("");

    const opts = q.options.map((o, oi) => {
      let cls = "";
      if (submitted) { if (oi === q.answer) cls = "correct"; else if (oi === chosenI) cls = "wrong"; }
      const sr = submitted ? (oi === q.answer ? " (correct answer)" : (oi === chosenI ? " (your answer, wrong)" : "")) : "";
      const te = q.teluguOptions && q.teluguOptions[oi] ? `<small class="tb-te-inline" lang="te">${esc(q.teluguOptions[oi])}</small>` : "";
      return `<button class="c-opt ${cls}" data-oi="${oi}" ${submitted ? "disabled" : ""} aria-pressed="${submitted && oi === chosenI ? "true" : "false"}"><span class="c-opt-k">${optionLetter(oi)}</span><span>${esc(o)}${te}</span>${sr ? `<span class="sr-only">${sr}</span>` : ""}</button>`;
    }).join("");
    const unitTitle = q.sec != null && ch.sections && ch.sections[q.sec] ? "Unit " + (q.sec + 1) + " · " + ch.sections[q.sec].title : "";

    const finishBtn = `<button class="c-page-btn primary js-finish">Finish practice →</button>`;

    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "mcq")}
    <div class="c-practice">
      <main id="stage" class="c-stage" tabindex="-1">
        <div class="c-stage-top">
          <span class="c-step-count"><b>Question ${i + 1} of ${pool.length}</b>${unitTitle ? " · " + esc(unitTitle) : ""}</span>
          <button class="c-linkbtn" id="flagQ" type="button" aria-pressed="${flags.has(q.ref) ? "true" : "false"}">${flags.has(q.ref) ? "★ Marked for review" : "☆ Mark for review"}</button>
        </div>
        <div class="c-progress-line"><span style="width:${Math.round((answeredN / pool.length) * 100)}%"></span></div>
        <h1 class="c-q">${esc(q.q)}</h1>
        ${q.teluguStem ? `<p class="tb-te-inline" lang="te">${esc(q.teluguStem)}</p>` : ""}
        <div class="c-opts" id="opts" role="group" aria-label="Options">${opts}</div>
        ${submitted ? h`
          <div class="c-explain ${chosenI === q.answer ? "ok" : "no"}" role="status">
            <b>${chosenI === q.answer ? "Correct." : "Not quite."}</b> Answer: <b>${optionLetter(q.answer)}. ${esc(q.options[q.answer] != null ? q.options[q.answer] : "—")}</b>
            ${explHtml(q, chosenI)}
            ${q.approach ? `<p class="c-approach"><b>How to approach it:</b> ${esc(q.approach)}</p>` : ""}
            ${q.trap ? `<p class="c-approach"><b>Common trap:</b> ${esc(q.trap)}</p>` : ""}
            ${q.telugu ? `<p lang="te" class="tb-te-inline">${esc(q.telugu)}</p>` : ""}
            ${chosenI !== q.answer ? unitLinkHtml(ch, q) : ""}
            ${chosenI !== q.answer ? `<p><button class="c-linkbtn" id="tryAgain" type="button">Try this question again</button></p>` : ""}
          </div>` : ""}
        <div class="c-learn-bar">
          <button class="c-page-btn" id="prevQ" ${prevN == null ? "disabled" : ""}>← Previous</button>
          ${!submitted && nextN != null ? `<button class="c-page-btn ghost" id="skipQ">Skip</button>` : ""}
          ${submitted
            ? (nextN == null ? finishBtn : `<button class="c-page-btn primary" id="nextQ">Next question →</button>`)
            : `<button class="c-page-btn primary" id="submitQ" disabled>Check answer</button>`}
        </div>
      </main>
      <aside class="c-qnav" aria-label="Question navigator">
        <h3>Questions</h3>
        <p class="c-fine">${answeredN}/${pool.length} answered${answeredN ? " · " + pool.filter((x) => (practiceRecord(x.ref) || {}).correct).length + " right" : ""}${markedN ? " · " + markedN + " marked" : ""}</p>
        ${concepts.length > 1 ? h`
        <label class="c-filter"><span>Show questions from</span>
          <select id="conceptFilter">
            <option value="">All units (${pool.length})</option>
            ${concepts.map((c) => `<option value="${esc(c)}" ${c === filter ? "selected" : ""}>${esc(c)} (${pool.filter((x) => x.concept === c).length})</option>`).join("")}
          </select>
        </label>` : ""}
        <div class="c-nav-grid">${nav}</div>
        <p class="c-fine c-legend-row"><span><i class="dot right"></i> right</span><span><i class="dot wrong"></i> wrong</span><span><i class="dot flagged"></i> marked</span></p>
        <div class="c-qnav-actions">
          ${answeredN ? `<button class="c-page-btn js-finish">Finish practice${unansweredN ? ` <small>(${unansweredN} left)</small>` : ""}</button>` : ""}
          <a class="c-page-btn" href="#/practice-results/${ch.id}">Results &amp; mistakes</a>
          ${answeredN ? `<button class="c-page-btn ghost" id="newAttempt">Start again</button>` : ""}
          <a class="c-page-btn ghost" href="#/chapter/${ch.id}">Save &amp; exit</a>
        </div>
      </aside>
    </div>`;

    const go = (n) => { if (n != null && pool[n]) location.hash = "#/practice/" + ch.id + "/" + encodeURIComponent(pool[n].ref); };
    byId("prevQ") && (byId("prevQ").onclick = () => go(prevN));
    byId("tryAgain") && (byId("tryAgain").onclick = () => { clearPracticeAnswer(q.ref); screenPractice(id, q.ref); });
    byId("nextQ") && (byId("nextQ").onclick = () => go(nextN));
    byId("skipQ") && (byId("skipQ").onclick = () => go(nextN));
    Array.from(document.querySelectorAll(".c-nav-dot")).forEach((d) => d.onclick = () => go(parseInt(d.dataset.n, 10)));
    byId("flagQ") && (byId("flagQ").onclick = () => {
      flags.has(q.ref) ? flags.delete(q.ref) : flags.add(q.ref);
      flagsSet(ch.id, flags); screenPractice(id, q.ref);
    });
    const cf = byId("conceptFilter");
    if (cf) cf.onchange = () => {
      try { sessionStorage.setItem(fKey, cf.value); } catch (e) { /* private mode */ }
      const keep = !cf.value || q.concept === cf.value;
      if (keep) screenPractice(id, q.ref);
      else if (location.hash === "#/practice/" + ch.id) screenPractice(id, "");
      else location.hash = "#/practice/" + ch.id;
    };
    Array.from(document.querySelectorAll(".js-finish")).forEach((b) => b.onclick = () => {
      finishPracticeAttempt(ch);
      location.hash = "#/practice-results/" + ch.id;
    });
    const na = byId("newAttempt");
    if (na) na.onclick = () => {
      startNewPracticeAttempt(ch);
      if (location.hash === "#/practice/" + ch.id) screenPractice(id, "");
      else location.hash = "#/practice/" + ch.id;
    };
    if (!submitted) {
      let pick = null;
      Array.from(document.querySelectorAll("#opts .c-opt")).forEach((b) => b.onclick = () => {
        pick = parseInt(b.dataset.oi, 10);
        document.querySelectorAll("#opts .c-opt").forEach((x) => { x.classList.remove("picked"); x.setAttribute("aria-pressed", "false"); });
        b.classList.add("picked"); b.setAttribute("aria-pressed", "true"); byId("submitQ").disabled = false;
      });
      byId("submitQ") && (byId("submitQ").onclick = () => {
        if (pick == null) return;
        savePracticeAnswer(q.ref, pick, pick === q.answer);
        if (pick !== q.answer) logMistake({ ref: q.ref, chapterId: ch.id, kind: "Practice", mode: "practice", q: q.q, at: Date.now() });
        else clearMistake(q.ref);
        screenPractice(id, q.ref);
      });
    }
    keyNav((n) => go(n > i ? nextN : prevN), i);
    announce("MCQ Practice question " + (i + 1) + " of " + pool.length);
    focusStage();
  }

  /* FE-003 — RESULTS & MISTAKES. Rendering this screen is read-only: it never
     writes sk("attempts"). Only the explicit Finish / Start-new-attempt buttons do. */
  function screenPracticeResults(id) {
    const ch = CD.chapter(id);
    if (!ch) return notFound();
    const pool = ch.getPractice ? ch.getPractice() : [];
    const answered = pool.filter((q) => practiceRecord(q.ref));
    const correct = answered.filter((q) => practiceRecord(q.ref).correct);
    const wrong = answered.filter((q) => !practiceRecord(q.ref).correct);
    const unansweredN = pool.length - answered.length;
    const flags = flagsGet(ch.id);
    const flagged = pool.filter((q) => flags.has(q.ref));
    const history = chapterAttempts(ch.id);
    const curFp = answered.length ? practiceFp(ch, answered) : null;
    const curFinished = !!curFp && history.some((a) => a.fp === curFp);
    const mistakes = reviewLog().filter((e) => e.chapterId === id);

    const reviewRow = (q) => {
      const r = practiceRecord(q.ref);
      const n = pool.indexOf(q) + 1;
      return h`<details class="c-rev ${r.correct ? "ok" : "no"}">
        <summary><span class="c-rev-mark">${r.correct ? "✓" : "✗"}</span><span>Q${n}. ${esc(q.q)}</span></summary>
        <div class="c-rev-body">
          <p><b>Your answer:</b> ${optionLetter(r.chosen)}. ${esc(q.options[r.chosen] != null ? q.options[r.chosen] : "—")}</p>
          <p><b>Correct answer:</b> ${optionLetter(q.answer)}. ${esc(q.options[q.answer] != null ? q.options[q.answer] : "—")}</p>
          ${explHtml(q, r.chosen)}
          ${q.approach ? `<p class="c-approach"><b>How to approach it:</b> ${esc(q.approach)}</p>` : ""}
          ${q.telugu ? `<p lang="te" class="tb-te-inline">${esc(q.telugu)}</p>` : ""}
          <p class="c-fine">${unitLinkHtml(ch, q)} <a href="#/practice/${ch.id}/${encodeURIComponent(q.ref)}">Open this question</a></p>
        </div>
      </details>`;
    };

    const historyRows = history.map((a, idx) => h`<li class="c-att">
      <b>Round ${history.length - idx}</b>
      <span>${a.correct}/${a.n} right · ${a.n}/${pool.length} answered</span>
      <small>${esc(new Date(a.at).toLocaleString("en-IN"))}</small>
    </li>`).join("");

    const mistakeRows = mistakes.map((m) => {
      const mode = m.mode || (m.kind === "PYQ" ? "pyq" : "practice");
      return h`<div class="c-review-item">
        <p>${esc((m.q || "").length > 170 ? m.q.slice(0, 170) + "…" : m.q)}</p>
        <a class="c-chip-btn" href="#/${mode === "pyq" ? "pyq" : "redo"}/${ch.id}/${encodeURIComponent(m.ref)}">Redo →</a>
      </div>`;
    }).join("");

    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "results")}
    <main id="stage" class="c-wrap narrow" tabindex="-1">
      <h1 class="c-h1">${!answered.length ? "No answers yet" : (curFinished ? "Round finished" : "Your results so far")}</h1>
      <p class="c-lead">${answered.length ? "Open any question to see why each option is right or wrong." : "Answer some MCQs and your results will show here."}</p>
      <div class="ac-results-grid">
        <div class="ac-stat"><small>Answered</small><b>${answered.length}/${pool.length}</b></div>
        <div class="ac-stat"><small>Correct</small><b>${correct.length}</b></div>
        <div class="ac-stat"><small>Incorrect</small><b>${wrong.length}</b></div>
      </div>
      <p class="c-fine">${unansweredN} not answered yet${flagged.length ? " · " + flagged.length + " marked for review" : ""}${answered.length && !curFinished ? " · press Finish practice to save this round" : ""}</p>
      <div class="ac-actions">
        ${pool.length ? `<a class="c-btn gold" href="#/practice/${ch.id}">${answered.length ? (unansweredN ? "Continue practising" : "Go through the questions") : "Start practising"}</a>` : ""}
        ${answered.length ? `<button class="c-btn ghost" id="newAttempt">Start again</button>` : ""}
      </div>

      ${answered.length ? h`
      <h2 class="c-sec">Answers and explanations</h2>
      ${wrong.length ? `<h3 class="c-rev-h">Incorrect (${wrong.length})</h3>${wrong.map(reviewRow).join("")}` : "<p>No incorrect answers in this attempt.</p>"}
      ${correct.length ? `<h3 class="c-rev-h">Correct (${correct.length})</h3>${correct.map(reviewRow).join("")}` : ""}
      ${unansweredN ? `<p class="c-fine">Answers for the ${unansweredN} unanswered question${unansweredN === 1 ? "" : "s"} stay hidden until you attempt them.</p>` : ""}` : ""}

      <h2 class="c-sec">Mistakes to redo</h2>
      ${mistakes.length ? `<div class="c-review-list">${mistakeRows}</div>` : `<p class="c-fine">No mistakes waiting in this chapter.</p>`}

      <h2 class="c-sec">Earlier rounds</h2>
      ${history.length ? `<ol class="c-att-list">${historyRows}</ol>` : `<p class="c-fine">No finished rounds yet.</p>`}
    </main>`;
    const nb = byId("newAttempt");
    if (nb) nb.onclick = () => {
      startNewPracticeAttempt(ch);
      location.hash = "#/practice/" + ch.id;
    };
    announce("Results and mistakes");
    focusStage();
  }

  /* ======================================================================
     SCREEN G — MASTER TEST (honest unavailable unless mapped)
     ====================================================================== */
  function screenTest(id) {
    const ch = CD.chapter(id);
    if (!ch) return notFound();
    const mapped = ch.masterTest;
    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "practice")}
    <main id="stage" class="c-wrap narrow" tabindex="-1">
      <h1 class="c-h1">${mapped ? "Chapter test" : "Chapter test coming soon"}</h1>
      ${mapped
        ? `<p class="c-lead">A timed test for this chapter.</p><a class="c-btn gold" href="${esc(mapped.href)}">${esc(mapped.label)}</a>`
        : `<p class="c-lead">A timed test for <b>${esc(ch.title)}</b> isn't ready yet. Until then, use the chapter's MCQs.</p>
           <a class="c-btn gold" href="#/practice/${ch.id}">Practise MCQs</a>`}
    </main>`;
    announce(mapped ? "Chapter test" : "Chapter test coming soon");
    focusStage();
  }

  /* ======================================================================
     SCREEN H — REVISION
     ====================================================================== */
  /* One-page revision sheet: each unit's one-line summary, comparison table,
     exam trap and memory aid, gathered from the lesson itself. */
  function screenRevise(id) {
    const ch = CD.chapter(id);
    if (!ch) return notFound();
    if (!ch.playable) return screenChapter(id);
    const mistakes = reviewLog().filter((e) => e.chapterId === id);
    const prefs = prefsGet();
    const units = (ch.sections || []).filter((s) => s && s.id).map((s, i) => {
      const mem = s.mnemonic ? `<p class="c-rs-mem"><b>Memory aid:</b> ${esc(s.mnemonic.hook || s.mnemonic.phrase || s.mnemonic.title || "")}</p>` : "";
      return h`
      <article class="c-rs-unit ${isUnderstood(s.id) ? "done" : ""}">
        <header><span class="c-dot ${isUnderstood(s.id) ? "done" : ""}" aria-hidden="true">${isUnderstood(s.id) ? "✓" : i + 1}</span><h2>${esc(s.title)}</h2><a class="c-see-all" href="#/learn/${ch.id}/${i}">Open unit →</a></header>
        ${s.revision ? `<p class="c-rs-line">${esc(s.revision)}</p>` : ""}
        ${(s.rows || []).length ? `<div class="c-table-scroll"><table class="c-rs-table"><tbody>${s.rows.map((r) => `<tr><th>${esc(r[0])}</th><td>${esc(r[1] || "")}</td></tr>`).join("")}</tbody></table></div>` : ""}
        ${s.trap ? `<p class="c-rs-trap"><b>Trap:</b> ${esc(s.trap)}</p>` : ""}
        ${mem}
        ${prefs.showTelugu && s.te ? `<p lang="te" class="tb-te-inline">${esc(s.te)}</p>` : ""}
      </article>`;
    }).join("");
    app.innerHTML = h`
    ${topbar(ch.title, "#/chapter/" + ch.id)}
    ${chapterTabs(ch, "revise")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <h1 class="c-h1">Revise: ${esc(ch.title)}</h1>
      <p class="c-lead">The whole chapter on one page: the key line, comparison and exam trap from every unit.</p>
      ${mistakes.length ? h`
      <section class="c-progress-card">
        <div class="c-pc-top"><b>${mistakes.length} question${mistakes.length === 1 ? "" : "s"} to redo</b><span class="c-fine">from your practice</span></div>
        <div class="c-review-list">${mistakes.slice(0, 5).map((m) => h`<div class="c-review-item">
          <p>${esc((m.q || "").length > 170 ? m.q.slice(0, 170) + "…" : m.q)}</p>
          <a class="c-chip-btn" href="#/${m.mode === "pyq" ? "pyq" : "redo"}/${ch.id}/${encodeURIComponent(m.ref)}">Redo →</a>
        </div>`).join("")}</div>
      </section>` : ""}
      <div class="c-rs">${units}</div>
    </main>`;
    announce("Revise " + ch.title);
    focusStage();
  }

  /* ======================================================================
     SCREEN I — PREFERENCES
     ====================================================================== */
  function screenPrefs() {
    const prefs = prefsGet();
    app.innerHTML = h`
    ${topbar("", "#/progress")}
    <main id="stage" class="c-wrap narrow" tabindex="-1">
      <h1 class="c-h1">Reading settings</h1>
      <p class="c-lead">These are saved for ${esc(who())} on this device.</p>
      <section class="c-panel">
        <h3>Text size</h3>
        <div class="c-seg" id="sizeSeg">
          ${["sm", "md", "lg"].map((s) => `<button class="c-seg-btn ${prefs.size === s ? "active" : ""}" data-size="${s}" aria-pressed="${prefs.size === s ? "true" : "false"}">${s === "sm" ? "Small" : s === "md" ? "Normal" : "Large"}</button>`).join("")}
        </div>
      </section>
      <section class="c-panel">
        <h3>Telugu explanations</h3>
        <label class="c-switch"><input type="checkbox" id="te" ${prefs.showTelugu ? "checked" : ""}/> <span>Show the Telugu explanation in every lesson unit</span></label>
      </section>
      <section class="c-panel">
        <h3>Motion</h3>
        <label class="c-switch"><input type="checkbox" id="rm" ${prefs.reduceMotion ? "checked" : ""}/> <span>Reduce animations</span></label>
      </section>
      ${dev(`<p class="c-fine prov">Stored as ${esc(sk("prefs"))}</p>`)}
    </main>`;
    Array.from(document.querySelectorAll("#sizeSeg .c-seg-btn")).forEach((b) => b.onclick = () => {
      prefs.size = b.dataset.size; prefsSet(prefs); screenPrefs();
    });
    byId("rm") && (byId("rm").onchange = (e) => { prefs.reduceMotion = e.target.checked; prefsSet(prefs); });
    byId("te") && (byId("te").onchange = (e) => { prefs.showTelugu = e.target.checked; prefsSet(prefs); });
    announce("Reading settings");
    focusStage();
  }

  function applyPrefs() {
    const prefs = prefsGet();
    document.body.classList.remove("rs-sm", "rs-md", "rs-lg");
    document.body.classList.add("rs-" + (prefs.size || "md"));
    document.body.classList.toggle("reduce-motion", !!prefs.reduceMotion);
    document.body.classList.toggle("hide-te", prefs.showTelugu === false);
  }

  function notFound() {
    app.innerHTML = h`${topbar("", "#/home")}
    <main id="stage" class="c-wrap" tabindex="-1">
      <h1 class="c-h1">Page not found</h1>
      <p class="c-lead">This link doesn't lead anywhere. <a href="#/home">Back to Today →</a></p>
    </main>`;
    focusStage();
  }

  function focusStage() {
    const s = byId("stage");
    if (s) { try { s.focus({ preventScroll: true }); } catch (e) { s.focus(); } window.scrollTo(0, 0); }
  }
  function announce(msg) {
    let live = document.getElementById("sr-live");
    if (!live) {
      live = document.createElement("div");
      live.id = "sr-live";
      live.className = "sr-only";
      live.setAttribute("aria-live", "polite");
      document.body.appendChild(live);
    }
    live.textContent = msg;
  }
  function keyNav(go, i) {
    document.onkeydown = (e) => {
      if (!e.key) return;
      const t = e.target;
      if (t && /INPUT|TEXTAREA|SELECT/.test(t.tagName)) return;
      if (t && t.closest && t.closest(".c-svg-scroll, [contenteditable='true']")) return;
      if (e.key === "ArrowRight") { e.preventDefault(); go(i + 1); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); go(i - 1); }
    };
  }

  function renderRoute(r, parts, rest) {
    if (r === "home" || r === "dashboard" || r === "") screenHome();
    else if (r === "week") screenWeek();
    else if (r === "family") screenFamily();
    else if (r === "plan") screenPlan(parts[1] || "");
    else if (r === "exam") screenExam(parts[1]);
    else if (r === "redo") redoQuestion(parts[1], rest);
    else if (r === "courses") screenCourses();
    else if (r === "subject") screenSubject(parts[1]);
    else if (r === "practice-hub") screenPracticeHub();
    else if (r === "revision-hub") screenRevisionHub();
    else if (r === "progress") screenProgress();
    else if (r === "chapter") screenChapter(parts[1]);
    else if (r === "learn") screenLearn(parts[1], parseInt(parts[2] || "0", 10));
    else if (r === "studio") screenStudio(parts[1], parts[2] != null ? parseInt(parts[2], 10) : 0);
    else if (r === "pyq") screenPYQ(parts[1], rest || null);
    else if (r === "practice-results") screenPracticeResults(parts[1]);
    else if (r === "practice") screenPractice(parts[1], rest || "");
    else if (r === "test") screenTest(parts[1]);
    else if (r === "revise") screenRevise(parts[1]);
    else if (r === "prefs") screenPrefs();
    else notFound();
  }

  function route() {
    document.onkeydown = null;
    const raw = (location.hash || "#/home").replace(/^#\//, "");
    const parts = raw.split("/");
    const r = parts[0] || "home";
    const rest = parts.slice(2).join("/");
    const needsChapter = ["chapter", "learn", "studio", "pyq", "practice", "practice-results", "test", "revise"].indexOf(r) >= 0;
    const go = () => {
      try { bindShellOnce(); syncShell();
        /* Parents only see the family view and reading settings. */
        if (isParent() && r !== "family" && r !== "prefs") { location.replace("#/family"); return; }
        renderRoute(r, parts, rest); }
      catch (err) {
        console.error("course route error", err);
        app.innerHTML = `<main class="c-wrap"><h1 class="c-h1">This page couldn't open.</h1><p class="c-lead">Try again, or go back to Today.</p>${dev(`<p class="c-fine">${esc(err && err.message)}</p>`)}<p><a class="c-btn gold" href="#/home">Back to Today</a></p></main>`;
      }
    };
    const P = window.CoursePremium;
    if (!P || !P.loadRegistry) return go();
    const prep = needsChapter && parts[1] ? P.ensure(parts[1]) : P.loadRegistry();
    prep.then(go).catch((err) => {
      window.__premiumLoadError = (err && err.message) || String(err);
      if (r === "home" || r === "dashboard" || r === "week" || r === "courses" || r === "") go();
      else {
        app.innerHTML = h`${topbar("", "#/home")}<main id="stage" class="c-wrap" tabindex="-1"><h1 class="c-h1">This chapter couldn't load</h1><p class="c-lead">Check your connection and reload the page.</p>${dev(`<p class="c-fine">${esc(window.__premiumLoadError)}</p>`)}<p><a class="c-btn gold" href="#/home">Back to Today</a></p></main>`;
        focusStage();
      }
    });
  }

  function boot() {
    if (!CD) {
      app.innerHTML = '<main class="c-wrap"><h1 class="c-h1">course-data.js failed to load.</h1></main>';
      return;
    }
    applyPrefs();
    bindShellOnce();
    window.addEventListener("hashchange", route);
    window.addEventListener("online", route);
    window.addEventListener("offline", route);
    if (!location.hash) location.hash = (isParent() ? "#/family" : "#/home");
    const P = window.CoursePremium;
    const start = () => route();
    /* A chapter link opens as soon as its own chapter is loaded; the list
       screens (Today, Subjects, Practice, Revise, Me) wait for every chapter
       so their counts are right. The skeleton in course.html shows meanwhile. */
    const chapterRoutes = ["chapter", "learn", "studio", "pyq", "practice", "practice-results", "test", "revise"];
    const firstIsChapter = () => {
      const p = (location.hash || "").replace(/^#\//, "").split("/");
      return chapterRoutes.indexOf(p[0]) >= 0 && !!p[1];
    };
    const afterReg = () => {
      const loadA = (CA && CA.load) ? CA.load() : Promise.resolve();
      return loadA.then(() => {
        if (firstIsChapter()) start();
        const ids = ((CA && CA.topics()) || []).filter((t) => t.chapterId && t.playable).map((t) => t.chapterId);
        const all = Promise.all(ids.map((id) => P.ensure(id)));
        if (!firstIsChapter()) return all.then(start, start);
        return all.catch(() => {});
      }, start);
    };
    setTimeout(cloudBackfill, 4000);
    if (P && P.loadRegistry) P.loadRegistry().then(afterReg, start);
    else start();
  }

  boot();
})();
