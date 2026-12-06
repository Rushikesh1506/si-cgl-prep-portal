/* course-data.js — thin facade over CoursePremium (FE-001B).

   Educational content comes only from Context/content via the registry.
   Legacy notes trees, mock banks and unrelated maths pools are not read. */
"use strict";

window.CourseData = (function () {
  const P = window.CoursePremium;

  function chapterList() {
    return P && P.list ? P.list() : [];
  }

  function chapter(id) {
    return P && P.chapter ? P.chapter(id) : null;
  }

  function learnFlow(chapId) {
    const ch = chapter(chapId);
    if (!ch) return { chapter: null, microLessons: [], steps: [] };
    if (!ch.playable) {
      const step = {
        mlIndex: 0,
        mlKey: ch.id,
        mlTitle: ch.title,
        authored: false,
        type: "pending",
        title: ch.title,
        notReadyReason: ch.notReadyReason,
        missing: ch.missing,
        incompatibleFields: ch.incompatibleFields,
      };
      return {
        chapter: ch,
        microLessons: [{ key: ch.id, title: ch.title, authored: false, minutes: null, steps: [step] }],
        steps: [step],
      };
    }
    const steps = (ch.sections || []).map((sec, i) => Object.assign({
      mlIndex: i,
      mlKey: sec.conceptId,
      mlTitle: sec.title,
      authored: true,
      stepIndex: 0,
      type: "premium-section",
      title: sec.title,
      section: sec,
    }));
    const microLessons = (ch.sections || []).map((sec) => ({
      key: sec.conceptId,
      id: sec.id,
      title: sec.title,
      authored: true,
      minutes: 12,
      steps: [{ type: "premium-section", title: sec.title }],
    }));
    return { chapter: ch, microLessons, steps };
  }

  function findPracticeItem(ch, token) {
    if (!ch || !ch.getPractice) return { pool: [], index: -1, item: null };
    const pool = ch.getPractice();
    if (!pool.length) return { pool, index: -1, item: null };
    const asNum = parseInt(token, 10);
    if (String(asNum) === String(token) && pool[asNum]) return { pool, index: asNum, item: pool[asNum] };
    const byRef = pool.findIndex((q) => q.ref === token);
    if (byRef >= 0) return { pool, index: byRef, item: pool[byRef] };
    return { pool, index: 0, item: pool[0], fallback: true };
  }

  function findPyqItem(ch, token) {
    if (!ch || !ch.getPYQs) return { pool: [], index: -1, item: null };
    const pool = ch.getPYQs();
    if (!pool.length) return { pool, index: -1, item: null };
    const byRef = pool.findIndex((q) => q.ref === token);
    if (byRef >= 0) return { pool, index: byRef, item: pool[byRef] };
    const asNum = parseInt(token, 10);
    const bySource = pool.find((p) => p.sourceIndex === asNum);
    if (bySource) return { pool, index: pool.indexOf(bySource), item: bySource };
    if (String(asNum) === String(token) && pool[asNum]) return { pool, index: asNum, item: pool[asNum] };
    return { pool, index: -1, item: null };
  }

  function diagnostics() {
    const doc = P && P.registryDoc ? P.registryDoc() : null;
    const chapters = doc && Array.isArray(doc.chapters) ? doc.chapters : [];
    return {
      sourceRoot: doc ? doc.sourceRoot : "Context/content",
      chapterCount: chapters.length,
      playableCount: chapters.filter((c) => c.playable).length,
      incomplete: chapters.filter((c) => !c.playable).map((c) => c.id),
      excludedWorkspaces: (doc && doc.excludedWorkspaces) || [],
      premium: P && P.coverage ? P.coverage() : null,
    };
  }

  return {
    learnFlow,
    chapter,
    chapterList,
    findPracticeItem,
    findPyqItem,
    diagnostics,
  };
})();
