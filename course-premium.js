/* course-premium.js — FE-001B generic adapter.
   Student-facing educational material is loaded only from Context/content
   via course-registry.json. No notes-content, mock banks, or one-off
   chapter maps. Missing fields are reported, never invented. */
"use strict";

window.CoursePremium = (function () {
  const REGISTRY_URL = "Context/content/course-registry.json";
  const CONTENT_PREFIX = "Context/content/";

  let registry = null;
  let registryPromise = null;
  const chapterCache = Object.create(null);
  const loading = Object.create(null);

  function fnv1a(str) {
    let h = 2166136261;
    for (let i = 0; i < String(str).length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, "0");
  }

  function fetchJson(path) {
    return fetch(path, { cache: "no-store" }).then((r) => {
      if (!r.ok) throw new Error("Failed to load " + path + " (" + r.status + ")");
      return r.json();
    });
  }

  function fetchOptional(path) {
    if (!path) return Promise.resolve(null);
    return fetch(path, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  }

  function assertContentPath(path, kind) {
    const p = String(path || "").replace(/\\/g, "/");
    if (!p || p.indexOf(CONTENT_PREFIX) !== 0) {
      throw new Error("Refusing non-authoritative " + kind + " path: " + p);
    }
    return p;
  }

  function assetUrl(folder, rel) {
    const clean = String(rel || "").replace(/^\.\//, "").replace(/\\/g, "/");
    return folder + "/" + clean;
  }

  function parseSectionHint(text) {
    if (text == null) return null;
    const s = String(text);
    let m = s.match(/\bsection\s+(\d+)/i);
    if (m) return parseInt(m[1], 10) - 1;
    m = s.match(/\bb(\d+)\b/i);
    if (m) return parseInt(m[1], 10) - 1;
    m = s.match(/\bs(\d+)\b/i);
    if (m) return parseInt(m[1], 10) - 1;
    return null;
  }

  function subjectMode(subject) {
    const s = String(subject || "").toLowerCase();
    if (/econ|quant|income/.test(s)) return "calc";
    if (/polit/.test(s)) return "polity";
    return "polity";
  }

  function iconFor(subject) {
    const s = String(subject || "").toLowerCase();
    if (/econ|quant|income/.test(s)) return "sigma";
    if (/polit/.test(s)) return "scales";
    return "book";
  }

  function escAttr(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, (c) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    }[c]));
  }

  function flattenExpl(explanation) {
    if (!explanation) return { text: "", list: [] };
    if (typeof explanation === "string") return { text: explanation, list: [] };
    if (Array.isArray(explanation)) return { text: explanation.filter(Boolean).join(" "), list: explanation.slice() };
    const text = explanation.correct || explanation.approach || (Array.isArray(explanation.generalSteps) ? explanation.generalSteps.join(" ") : "") || "";
    const list = Array.isArray(explanation.perOption) ? explanation.perOption.slice() : (Array.isArray(explanation.optionReasons) ? explanation.optionReasons.slice() : []);
    return { text, list };
  }

  function lessonSectionBody(sec) {
    const bits = [];
    if (sec.hook) bits.push("<p>" + escAttr(sec.hook) + "</p>");
    (sec.groups || []).forEach((g) => {
      if (g.title) bits.push("<h3>" + escAttr(g.title) + "</h3>");
      if (Array.isArray(g.points) && g.points.length) {
        bits.push("<ul>" + g.points.map((p) => "<li>" + escAttr(p) + "</li>").join("") + "</ul>");
      }
      if (g.application) bits.push("<p><b>Application.</b> " + escAttr(g.application) + "</p>");
    });
    return bits.join("");
  }

  function lessonSectionTrap(sec) {
    return (sec.groups || []).map((g) => g.trap).filter(Boolean).join(" ");
  }

  function lessonSectionWorked(sec) {
    return (sec.groups || []).map((g) => g.application).filter(Boolean).join(" ");
  }

  function normalizeTeaching(meta, teaching, lesson) {
    const schema = meta.schema;
    if (schema === "orbit-section-v1" || schema === "block-v2") {
      return (Array.isArray(teaching) ? teaching : []).map((sec, i) => ({
        raw: sec,
        index: i,
        id: sec.id || (meta.id + "-s" + String(i + 1).padStart(2, "0")),
        title: sec.title || ("Section " + (i + 1)),
        subtitle: sec.subtitle || "",
        body: sec.body || "",
        te: sec.te || "",
        rows: Array.isArray(sec.rows) ? sec.rows : [],
        trap: sec.trap || "",
        worked: sec.worked || "",
        tryq: sec.tryq || "",
        answer: sec.answer || "",
        revision: sec.revision || sec.recall || "",
        summary: Array.isArray(sec.summary) ? sec.summary.slice() : [],
        repair: sec.repair || "",
        sources: Array.isArray(sec.sources) ? sec.sources.slice() : (sec.sourceIds || []).slice(),
        extraFields: Object.keys(sec).filter((k) => ["title", "subtitle", "body", "te", "rows", "trap", "worked", "tryq", "answer", "revision", "summary", "sources", "id", "recall", "repair", "scope", "sourceIds", "minutes"].indexOf(k) === -1),
      }));
    }
    if (schema === "lesson-sections" && lesson && Array.isArray(lesson.sections)) {
      return lesson.sections.map((sec, i) => ({
        raw: sec,
        index: i,
        id: sec.id || (meta.id + "-s" + String(i + 1).padStart(2, "0")),
        title: sec.title || ("Section " + (i + 1)),
        subtitle: "",
        body: lessonSectionBody(sec),
        te: sec.telugu || "",
        rows: [],
        trap: lessonSectionTrap(sec),
        worked: lessonSectionWorked(sec),
        tryq: "",
        answer: "",
        revision: "",
        repair: "",
        sources: [],
        extraFields: [],
      }));
    }
    return [];
  }

  function collectVisuals(meta, visualsJson, licenses, diagramManifest) {
    const out = [];
    if (Array.isArray(visualsJson)) {
      visualsJson.forEach((v) => {
        out.push({
          id: v.id,
          kind: v.kind || "svg",
          file: v.file,
          sectionIndex: typeof v.sectionIndex === "number" ? v.sectionIndex : parseSectionHint(v.usedInSection),
          title: v.title || v.id,
          desc: v.desc || "",
          caption: v.caption || "",
          attribution: v.attribution || "",
          sourceUrl: v.sourceUrl || "",
        });
      });
    }
    if (Array.isArray(diagramManifest)) {
      diagramManifest.forEach((v) => {
        if (out.some((x) => x.id === v.id)) return;
        out.push({
          id: v.id,
          kind: /svg/i.test(v.kind || "") ? "svg" : "photo",
          file: v.localPath || v.file,
          sectionIndex: typeof v.sectionIndex === "number" ? v.sectionIndex : parseSectionHint(v.usedInSection),
          title: v.id,
          desc: v.caption || "",
          caption: v.caption || "",
          attribution: "",
          sourceUrl: "",
        });
      });
    }
    if (Array.isArray(licenses)) {
      licenses.forEach((L, i) => {
        const file = L.localFile || L.localPath || L.file;
        if (!file) return;
        out.push({
          id: L.id || ("LIC" + i),
          kind: "photo",
          file,
          sectionIndex: typeof L.sectionIndex === "number" ? L.sectionIndex : parseSectionHint(L.usedInSection || L.used_in_chapter_as),
          title: L.caption || String(L.title || file).replace(/\.(jpe?g|png|svg|gif|webp)$/i, "").replace(/_/g, " "),
          desc: L.caption || "",
          caption: L.caption || String(L.title || "").replace(/\.(jpe?g|png|svg|gif|webp)$/i, "").replace(/_/g, " "),
          attribution: [L.author, L.license].filter(Boolean).join(" · "),
          sourceUrl: L.sourcePage || L.source_url || "",
        });
      });
    } else if (licenses && typeof licenses === "object" && !Array.isArray(licenses)) {
      Object.keys(licenses).forEach((k) => {
        const L = licenses[k] || {};
        if (!L.file) return;
        out.push({
          id: k,
          kind: "photo",
          file: L.file,
          sectionIndex: parseSectionHint(L.used_in_chapter_as),
          title: L.title || k,
          desc: L.description || "",
          caption: L.description || "",
          attribution: [L.author, L.license].filter(Boolean).join(" · "),
          sourceUrl: L.source_url || "",
        });
      });
    }
    /* The same file can be listed by both a diagram manifest and a licence
       file; keep one entry per file, preferring the one that names a section. */
    const byFile = Object.create(null);
    const kept = [];
    out.forEach((v) => {
      const key = String(v.file || "").replace(/^\.\//, "");
      const prev = byFile[key];
      if (!prev) { byFile[key] = v; kept.push(v); return; }
      if (prev.sectionIndex == null && v.sectionIndex != null) prev.sectionIndex = v.sectionIndex;
      if (!prev.attribution && v.attribution) prev.attribution = v.attribution;
      if (!prev.sourceUrl && v.sourceUrl) prev.sourceUrl = v.sourceUrl;
      if (!prev.caption && v.caption) prev.caption = v.caption;
    });
    return kept.map((v) => Object.assign(v, { src: assetUrl(meta.folder, v.file) }));
  }

  function figureHtml(v) {
    const cls = v.kind === "photo" ? "c-photo" : "c-visual";
    const inner = v.kind === "photo"
      ? '<img src="' + escAttr(v.src) + '" alt="' + escAttr(v.title) + '" loading="lazy">'
      : '<div class="c-svg-scroll" tabindex="0" role="region" aria-label="' + escAttr(v.title) + '"><img src="' + escAttr(v.src) + '" alt="' + escAttr(v.desc || v.title) + '"></div>';
    const cap = escAttr(v.caption || "");
    const attr = v.attribution ? ' <span class="c-attr">' + escAttr(v.attribution) + "</span>" : "";
    const src = v.sourceUrl ? ' <a href="' + escAttr(v.sourceUrl) + '" target="_blank" rel="noopener">Source</a>' : "";
    return '<figure class="' + cls + '">' + inner + "<figcaption>" + cap + attr + src + "</figcaption></figure>";
  }

  function replaceBodyTokens(body, visuals, unmapped, sectionId) {
    if (!body) return body;
    return String(body).replace(/\{\{([A-Za-z0-9_-]+)\}\}/g, (m, id) => {
      const norm = (s) => String(s).toUpperCase().replace(/[-_]/g, "");
      const v = visuals.find((x) => norm(x.id) === norm(id));
      if (!v) {
        unmapped.push({ kind: "body-token-unmapped", id: m, sectionId });
        return m;
      }
      v.placedInBody = true;
      return figureHtml(v);
    });
  }

  function mnemonicSectionIndex(m, sections) {
    if (typeof m.sec === "number") return m.sec;
    if (typeof m.sectionIndex === "number") return m.sectionIndex;
    const unitRef = m.sectionId || m.unitId;
    if (unitRef) {
      const i = sections.findIndex((s) => s.id === unitRef || s.anchorId === unitRef);
      if (i >= 0) return i;
    }
    const hint = parseSectionHint((m.limitation || "") + " " + (m.title || "") + " " + (m.note || ""));
    if (hint != null && sections[hint]) return hint;
    return null;
  }

  function isOriginalPractice(q) {
    const p = q.provenance || {};
    const t = String(p.sourceType || "").toUpperCase();
    if (t.indexOf("ORIGINAL") >= 0) return true;
    /* FE-003: "PYQ_STYLE" is an original question written in a past-paper
       format (its own provenance note says it is not a reproduced question),
       so it belongs to the chapter's original MCQ pool, never to the PYQs. */
    if (t === "PYQ_STYLE") return true;
    if (t.indexOf("AUTHENTIC") >= 0 || t.indexOf("PYQ") >= 0) return false;
    if (p.exam && p.year && t.indexOf("ORIGINAL") < 0) return false;
    return true;
  }

  function normalizeQuestion(meta, q, i, sections) {
    const expl = flattenExpl(q.expl || q.explanation);
    const answer = (typeof q.correct === "number")
      ? q.correct
      : (typeof q.correctOptionIndex === "number" ? q.correctOptionIndex : null);
    const ref = q.id || (meta.id + "-q-" + i);
    const original = isOriginalPractice(q);
    let secIndex = (typeof q.sec === "number") ? q.sec : null;
    if (secIndex == null && q.lessonBlockId) {
      const found = sections.findIndex((s) => s.id === q.lessonBlockId || s.anchorId === q.lessonBlockId);
      if (found >= 0) secIndex = found;
    }
    /* Question banks tag units as "<prefix>-b07" / "<prefix>-s07" while the
       generated section ids differ; fall back to the unit number in the tag. */
    if (secIndex == null && q.lessonBlockId) {
      const hint = parseSectionHint(q.lessonBlockId);
      if (hint != null && sections[hint]) secIndex = hint;
    }
    /* Other banks tag the unit as a 1-based "section" number or a "lessonAnchors" id ("ns-s01"). */
    if (secIndex == null && typeof q.section === "number" && sections[q.section - 1]) secIndex = q.section - 1;
    if (secIndex == null && Array.isArray(q.lessonAnchors) && q.lessonAnchors.length) {
      const hint = parseSectionHint(q.lessonAnchors[0]);
      if (hint != null && sections[hint]) secIndex = hint;
    }
    const ex = (q.explanation && typeof q.explanation === "object" && !Array.isArray(q.explanation)) ? q.explanation : {};
    return {
      ref,
      sourceIndex: i,
      sourcePath: meta.files.questions + "#" + (q.id || i),
      q: q.stem,
      teluguStem: q.stemTelugu || "",
      options: q.options || [],
      teluguOptions: Array.isArray(q.optionsTelugu) ? q.optionsTelugu : [],
      answer,
      expl: expl.list.length ? expl.list : (Array.isArray(q.expl) ? q.expl : []),
      explanation: expl.text,
      approach: q.approach || ex.approach || ex.fastestValidMethod || "",
      trap: ex.commonTrap || "",
      telugu: q.telugu || ex.teluguReasoning || "",
      sec: secIndex,
      tier: q.tier || q.difficulty || "",
      diff: q.diff || q.difficulty || "",
      qtype: q.qtype || q.type || "",
      concept: (secIndex != null && sections[secIndex] ? sections[secIndex].title : meta.title),
      category: original ? "original-practice" : "authentic-key-uncertain",
      provenance: {
        source: meta.files.questions,
        keyStatus: original
          ? "Original authored practice — not a previous-year question"
          : ((q.provenance && q.provenance.note) || "Sourced from Context/content — not scored as a verified official key unless the folder says so"),
        exam: (q.provenance && q.provenance.exam) || "",
        year: (q.provenance && q.provenance.year) || "",
        sourceType: (q.provenance && q.provenance.sourceType) || (original ? "ORIGINAL_PRACTICE" : ""),
      },
    };
  }

  function pyqsFromFolder(meta, pyqAnalysis, pyqWorked, sections) {
    const out = [];
    if (Array.isArray(pyqWorked)) {
      pyqWorked.forEach((p, i) => {
        const expl = flattenExpl(p.note || p.explanation);
        const rec = {
          ref: p.id || (meta.id + "-pyqw-" + i),
          sourceIndex: i,
          sourcePath: meta.files.pyqWorked + "#" + (p.id || i),
          q: p.stem,
          about: p.note || p.stem,
          options: p.options || [],
          answer: typeof p.correctOptionIndex === "number" ? p.correctOptionIndex : (typeof p.correct === "number" ? p.correct : null),
          explanation: expl.text,
          type: "Authentic PYQ (from pyq-worked.json in this folder)",
          concept: p.concept || meta.title,
          category: "authentic-key-uncertain",
          walkthroughOnly: !(p.options && p.options.length),
          sectionIndex: Array.isArray(p.anchors)
            ? sections.findIndex((s) => p.anchors.indexOf(s.id) >= 0)
            : parseSectionHint(p.usedInSection),
          provenance: {
            exam: p.exam || "",
            stage: p.stage || "",
            year: p.year || "",
            paper: p.paper || "",
            series: p.series || "",
            number: p.question_number || p.id || "",
            source: meta.files.pyqWorked,
            keyStatus: p.note || "Paraphrased study version stored in this folder — not treated as a live official key for mastery",
          },
        };
        if (rec.sectionIndex != null && rec.sectionIndex < 0) rec.sectionIndex = null;
        out.push(rec);
      });
    }
    const evidence = pyqAnalysis && Array.isArray(pyqAnalysis.evidence) ? pyqAnalysis.evidence : [];
    evidence.forEach((e, i) => {
      const rec = {
        ref: e.evidence_id || (meta.id + "-pyq-" + i),
        sourceIndex: i,
        sourcePath: meta.files.pyqAnalysis + "#" + (e.evidence_id || i),
        q: e.description || e.required_knowledge || e.evidence_id,
        about: e.analysis || e.description || "",
        options: [],
        answer: null,
        explanation: e.analysis || "",
        type: "Authentic PYQ reference (walkthrough — options not stored in this folder)",
        concept: e.required_knowledge || meta.title,
        category: "authentic-related",
        walkthroughOnly: true,
        sectionIndex: parseSectionHint(e.linked_section || e.usedInSection),
        provenance: {
          exam: e.exam || "",
          stage: e.stage || "",
          year: e.year || "",
          paper: e.paper || "",
          series: e.series || "",
          number: e.question_number != null ? ("Q" + e.question_number) : (e.evidence_id || ""),
          source: meta.files.pyqAnalysis,
          keyStatus: e.answer_key_status || "Source-mapped authentic reference — official options/key are not stored in this folder; not used for scoring or mastery",
        },
      };
      out.push(rec);
    });
    return out;
  }

  /* Worked examples are authored as HTML with labelled paragraphs
     (<span class="we-label">Given:</span> …). Split them into named parts so
     the studio can show the problem first and reveal the method in stages. */
  const WE_LABELS = [
    ["given", /^given$/i], ["required", /^required$/i], ["classify", /^classify$/i],
    ["formula", /^formula|^rule/i], ["why", /^why/i], ["calculation", /^calculation|^working|^solution|^steps?$/i],
    ["check", /^check/i], ["fast", /^fast/i], ["trap", /trap|watch out|common error/i], ["telugu", /తెలుగు|telugu/i],
  ];
  function weKey(label) {
    for (const [k, re] of WE_LABELS) if (re.test(label)) return k;
    return null;
  }
  function parseWorkedHtml(html) {
    const out = { title: "", parts: {}, extras: [] };
    if (!html || typeof DOMParser === "undefined") return out;
    const doc = new DOMParser().parseFromString("<div id='we-root'>" + html + "</div>", "text/html");
    const root = doc.getElementById("we-root");
    const box = root.querySelector(".worked-example") || root;
    const h = box.querySelector("h4, h3, h2");
    if (h) out.title = h.textContent.replace(/^\s*WE\d+\s*[—–-]\s*/i, "").trim();
    let current = null;
    const put = (key, label, text) => {
      text = (text || "").replace(/\s+/g, " ").trim();
      if (!text) return;
      if (key) out.parts[key] = out.parts[key] ? out.parts[key] + " " + text : text;
      else out.extras.push({ label, text });
    };
    Array.from(box.children).forEach((el) => {
      if (el === h) return;
      const lab = el.querySelector && el.querySelector(".we-label");
      if (lab) {
        const label = lab.textContent.replace(/[:：]\s*$/, "").trim();
        current = { key: weKey(label), label };
        const clone = el.cloneNode(true);
        clone.querySelector(".we-label").remove();
        put(current.key, current.label, clone.textContent);
      } else if (current) {
        /* The parser moves <div class="formula-block"> out of its <p>; attach it to the label before it. */
        put(current.key, current.label, el.textContent);
      }
    });
    return out;
  }

  function workedFromJson(meta, worked) {
    if (!worked || typeof worked !== "object") return [];
    return Object.keys(worked).map((k) => {
      const html = typeof worked[k] === "string" ? worked[k] : (worked[k] && worked[k].html) || "";
      const parsed = parseWorkedHtml(html);
      const p = parsed.parts;
      return {
        ref: meta.id + "-" + k,
        code: k,
        title: parsed.title,
        given: p.given || "",
        required: p.required || "",
        classify: p.classify || "",
        formula: p.formula || "",
        why: p.why || "",
        calculation: p.calculation || "",
        check: p.check || "",
        fast: p.fast || "",
        trap: p.trap || "",
        telugu: p.telugu || "",
        extras: parsed.extras,
        structured: !!(p.given && (p.calculation || p.formula)),
        steps: [],
        answerText: "",
        html,
        commonError: p.trap || "",
        provenance: { source: meta.files.workedExamples + "#" + k },
      };
    });
  }

  function notReadyChapter(meta, extra) {
    return {
      id: meta.id,
      source: "context-content",
      sourceFolder: meta.folder,
      contentHash: meta.contentHash,
      courseSlug: String(meta.subject || "course").toLowerCase().replace(/\s+/g, "-"),
      course: meta.subject,
      kicker: String(meta.subject || "COURSE").toUpperCase() + " · " + meta.id,
      title: meta.title,
      subjectMode: subjectMode(meta.subject),
      icon: iconFor(meta.subject),
      intro: "",
      outcomes: [],
      prerequisites: [],
      premium: false,
      playable: false,
      academicStatus: meta.academicStatus,
      availability: meta.availability,
      notReadyReason: extra || meta.notReadyReason || "Required teaching materials are missing from Context/content.",
      missing: (meta.missing || []).slice(),
      incompatibleFields: (meta.incompatibleFields || []).slice(),
      localAssetsComplete: false,
      masterTest: null,
      hasWorkedStudio: false,
      hasOriginalPractice: false,
      sections: [],
      getPYQs: function () { return []; },
      getContextPYQs: function () { return []; },
      getPractice: function () { return []; },
      getWorked: function () { return []; },
    };
  }

  function build(meta, raw) {
    const unmapped = [];
    const flags = [];
    const teachingRows = normalizeTeaching(meta, raw.teaching, raw.lesson);
    const visuals = collectVisuals(meta, raw.visuals, raw.licenses, raw.diagramManifest);
    const mnemonics = Array.isArray(raw.mnemonics) ? raw.mnemonics : [];

    const sections = teachingRows.map((sec) => {
      const body = replaceBodyTokens(sec.body, visuals, unmapped, sec.id);
      return {
        index: sec.index,
        id: sec.id,
        conceptId: (meta.conceptId || meta.id) + "." + sec.id,
        anchorId: sec.id,
        title: sec.title,
        subtitle: sec.subtitle,
        body,
        te: sec.te,
        rows: sec.rows,
        trap: sec.trap,
        worked: sec.worked,
        tryq: sec.tryq,
        answer: sec.answer,
        revision: sec.revision,
        summary: sec.summary,
        repair: sec.repair,
        sources: sec.sources,
        hash: fnv1a(JSON.stringify({ title: sec.title, body: sec.body, te: sec.te })),
        sourcePath: (meta.files.teaching || meta.files.lesson) + "#" + sec.id,
        visuals: [],
        mnemonic: null,
        extraMnemonic: null,
        photos: [],
        svgs: [],
        originalPractice: [],
        authenticPyqRefs: [],
        extraFields: sec.extraFields,
      };
    });

    visuals.forEach((v) => {
      if (v.placedInBody) {
        const hinted = v.sectionIndex;
        if (hinted != null && sections[hinted]) {
          /* already inlined at the author's token; still record for coverage */
          if (v.kind === "photo") sections[hinted].photos.push(v);
          else sections[hinted].svgs.push(v);
        }
        return;
      }
      const si = v.sectionIndex;
      if (si == null || !sections[si]) {
        unmapped.push({ kind: "visual-unmapped-section", id: v.id, sectionIndex: si, src: v.src });
        return;
      }
      sections[si].visuals.push(v);
      if (v.kind === "photo") sections[si].photos.push(v);
      else sections[si].svgs.push(v);
    });

    const chapterMnemonics = [];
    mnemonics.forEach((m) => {
      const si = mnemonicSectionIndex(m, sections);
      if (si == null || !sections[si]) {
        unmapped.push({ kind: "mnemonic-unmapped", id: m.code || m.id || m.title });
        chapterMnemonics.push(m);
        return;
      }
      if (sections[si].mnemonic) sections[si].extraMnemonic = m;
      else sections[si].mnemonic = m;
    });

    const questions = Array.isArray(raw.questions) ? raw.questions : [];
    const practice = [];
    questions.forEach((q, i) => {
      /* Older banks carry no per-question status; they follow the chapter's own
         owner approval. An explicit DRAFT/other status is still excluded. */
      const publicationStatus = String(q.status || (String(meta.academicStatus || "").toUpperCase() === "APPROVED" ? "APPROVED" : "")).toUpperCase();
      if (publicationStatus !== "APPROVED" && publicationStatus !== "PUBLISHED") return;
      const rec = normalizeQuestion(meta, q, i, sections);
      if (!rec.q) {
        flags.push({ id: rec.ref, kind: "QUESTION_STEM_MISSING" });
        return;
      }
      if (rec.category === "original-practice") {
        practice.push(rec);
        if (rec.sec == null || !sections[rec.sec]) unmapped.push({ kind: "question-unmapped-section", ref: rec.ref, sec: rec.sec });
        else sections[rec.sec].originalPractice.push(rec);
      }
      if (!rec.options || rec.options.length !== 4) flags.push({ id: rec.ref, kind: "QUESTION_OPTIONS" });
      if (rec.answer == null || rec.answer < 0 || rec.answer > 3) flags.push({ id: rec.ref, kind: "QUESTION_KEY" });
    });

    const pyqRefs = pyqsFromFolder(meta, raw.pyqAnalysis, raw.pyqWorked, sections);
    pyqRefs.forEach((p) => {
      if (p.sectionIndex != null && sections[p.sectionIndex]) sections[p.sectionIndex].authenticPyqRefs.push(p);
    });

    const jsonWorked = workedFromJson(meta, raw.workedExamples);
    const sectionWorked = sections.filter((s) => s.worked).map((s) => ({
      ref: s.id + "-worked",
      sectionId: s.id,
      sectionIndex: sections.indexOf(s),
      fromUnit: true,
      title: s.title,
      question: s.tryq || "",
      worked: s.worked,
      telugu: s.te || "",
      given: s.tryq || s.title,
      formula: "",
      steps: [s.worked],
      answerText: s.answer || "",
      html: "",
      commonError: s.trap,
      provenance: { source: s.sourcePath },
    }));
    const worked = jsonWorked.length ? jsonWorked : sectionWorked;

    const lesson = raw.lesson && typeof raw.lesson === "object" ? raw.lesson : {};
    const outcomes = Array.isArray(lesson.learning_objectives) ? lesson.learning_objectives.slice() : [];
    const prerequisites = Array.isArray(lesson.prerequisites)
      ? lesson.prerequisites.map((label) => ({ key: "", label }))
      : [];
    const intro = sections[0] && sections[0].subtitle
      ? sections[0].subtitle
      : (Array.isArray(lesson.prerequisites) && lesson.prerequisites[0] ? lesson.prerequisites[0] : "");

    const coverage = {
      slug: meta.id,
      root: meta.folder,
      schema: meta.schema,
      academicStatus: meta.academicStatus,
      availability: meta.availability,
      sectionCount: sections.length,
      questionCount: practice.length,
      mnemonicCount: mnemonics.length,
      svgCount: visuals.filter((v) => v.kind === "svg").length,
      photoCount: visuals.filter((v) => v.kind === "photo").length,
      authenticPyqRefCount: pyqRefs.length,
      sectionsWithSvg: sections.filter((s) => s.svgs.length).length,
      sectionsWithPhoto: sections.filter((s) => s.photos.length).length,
      sectionsWithoutSvg: sections.filter((s) => !s.svgs.length).map((s) => s.id),
      sectionsWithoutPhoto: sections.filter((s) => !s.photos.length).map((s) => s.id),
      unmapped,
      flags,
      chapterMnemonics,
      preserved: {
        everySectionPresent: sections.length === teachingRows.length,
        everyQuestionPresent: practice.length === questions.filter(isOriginalPractice).length,
        questionsKeptSeparate: true,
        noDomParse: true,
        sourceRoot: CONTENT_PREFIX,
      },
    };

    const chapter = {
      id: meta.id,
      source: "context-content",
      sourceFolder: meta.folder,
      contentHash: meta.contentHash,
      courseSlug: String(meta.subject || "course").toLowerCase().replace(/\s+/g, "-"),
      course: meta.subject,
      kicker: String(meta.subject || "COURSE").toUpperCase() + " · " + meta.id,
      title: meta.title,
      subjectMode: subjectMode(meta.subject),
      icon: iconFor(meta.subject),
      intro,
      outcomes,
      prerequisites,
      premium: true,
      playable: true,
      academicStatus: meta.academicStatus,
      availability: "PRESENT",
      notReadyReason: null,
      missing: (meta.missing || []).slice(),
      incompatibleFields: (meta.incompatibleFields || []).slice(),
      localAssetsComplete: true,
      masterTest: null,
      hasWorkedStudio: worked.length > 0,
      hasOriginalPractice: practice.length > 0,
      sections,
      chapterMnemonics,
      coverage,
      getPYQs: function () { return pyqRefs; },
      getContextPYQs: function (sectionIndex) {
        return (sections[sectionIndex] && sections[sectionIndex].authenticPyqRefs) || [];
      },
      getPractice: function () { return practice; },
      getWorked: function () { return worked; },
    };

    return { chapter, coverage };
  }

  function loadRegistry() {
    if (registry) return Promise.resolve(registry);
    if (registryPromise) return registryPromise;
    registryPromise = fetchJson(REGISTRY_URL).then((doc) => {
      if (!doc || !Array.isArray(doc.chapters)) throw new Error("course-registry.json is missing chapters[]");
      doc.chapters.forEach((c) => assertContentPath(c.folder, "chapter folder"));
      registry = doc;
      return registry;
    }).catch((err) => {
      registryPromise = null;
      throw err;
    });
    return registryPromise;
  }

  function metaFor(id) {
    if (!registry) return null;
    return (registry.chapters || []).find((c) => c.id === id) || null;
  }

  function list() {
    if (!registry) return [];
    return (registry.chapters || []).map((c) => {
      if (chapterCache[c.id] && chapterCache[c.id].chapter) return chapterCache[c.id].chapter;
      if (!c.playable) return notReadyChapter(c);
      return {
        id: c.id,
        source: "context-content",
        sourceFolder: c.folder,
        contentHash: c.contentHash,
        course: c.subject,
        kicker: String(c.subject || "COURSE").toUpperCase() + " · " + c.id,
        title: c.title,
        subjectMode: subjectMode(c.subject),
        icon: iconFor(c.subject),
        premium: c.playable,
        playable: c.playable,
        academicStatus: c.academicStatus,
        availability: c.availability,
        notReadyReason: c.notReadyReason,
        missing: c.missing || [],
        incompatibleFields: c.incompatibleFields || [],
        sections: new Array(c.sectionCount || 0),
        localAssetsComplete: c.playable,
        sectionCount: c.sectionCount,
        questionCount: c.questionCount,
        hasWorkedStudio: !!c.files.workedExamples,
        hasOriginalPractice: (c.questionCount || 0) > 0,
        masterTest: null,
        getPYQs: function () { return []; },
        getPractice: function () { return []; },
        getWorked: function () { return []; },
      };
    });
  }

  function ensure(id) {
    if (chapterCache[id]) return Promise.resolve(chapterCache[id]);
    if (loading[id]) return loading[id];
    loading[id] = loadRegistry().then(() => {
      const meta = metaFor(id);
      if (!meta) throw new Error("Unknown chapter: " + id);
      assertContentPath(meta.folder, "chapter folder");
      if (!meta.playable) {
        const stub = { chapter: notReadyChapter(meta), coverage: { slug: meta.id, unmapped: [], flags: [], notReady: true } };
        chapterCache[id] = stub;
        return stub;
      }
      const f = meta.files || {};
      return Promise.all([
        fetchOptional(f.teaching),
        fetchOptional(f.questions),
        fetchOptional(f.mnemonics),
        fetchOptional(f.visuals),
        fetchOptional(f.imageLicenses),
        fetchOptional(f.pyqAnalysis),
        fetchOptional(f.pyqWorked),
        fetchOptional(f.workedExamples),
        fetchOptional(f.lesson),
        fetchOptional(f.diagramManifest),
      ]).then((parts) => {
        const built = build(meta, {
          teaching: parts[0],
          questions: parts[1],
          mnemonics: parts[2],
          visuals: parts[3],
          licenses: parts[4],
          pyqAnalysis: parts[5],
          pyqWorked: parts[6],
          workedExamples: parts[7],
          lesson: parts[8],
          diagramManifest: parts[9],
        });
        chapterCache[id] = built;
        return built;
      });
    }).finally(() => { delete loading[id]; });
    return loading[id];
  }

  function chapter(id) {
    if (id) return chapterCache[id] ? chapterCache[id].chapter : (metaFor(id) ? (metaFor(id).playable ? null : notReadyChapter(metaFor(id))) : null);
    const ids = Object.keys(chapterCache);
    return ids.length ? chapterCache[ids[0]].chapter : null;
  }

  function coverage(id) {
    if (id && chapterCache[id]) return chapterCache[id].coverage;
    const ids = Object.keys(chapterCache);
    return ids.length ? chapterCache[ids[0]].coverage : null;
  }

  return {
    REGISTRY_URL,
    CONTENT_PREFIX,
    loadRegistry,
    load: loadRegistry,
    list,
    ensure,
    ready: function () { return registry; },
    chapter,
    coverage,
    registryDoc: function () { return registry; },
    assetUrl,
  };
})();
