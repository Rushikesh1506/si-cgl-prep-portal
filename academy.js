/* academy.js — FE-002 student journey helpers.
   Packet identity comes from Context/content/academy-packet.json (frozen P01
   joined to the content registry). Does not write unlock or canonical notes. */
"use strict";

window.CourseAcademy = (function () {
  const PACKET_URL = "Context/content/academy-packet.json";
  let packet = null;
  let loadPromise = null;

  function load() {
    if (packet) return Promise.resolve(packet);
    if (loadPromise) return loadPromise;
    loadPromise = fetch(PACKET_URL, { cache: "no-store" }).then((r) => {
      if (!r.ok) throw new Error("Failed to load " + PACKET_URL + " (" + r.status + ")");
      return r.json();
    }).then((doc) => {
      packet = doc;
      return packet;
    }).catch((err) => {
      loadPromise = null;
      throw err;
    });
    return loadPromise;
  }

  function ready() { return packet; }

  function topics() { return (packet && packet.topics) || []; }

  function topic(conceptId) {
    return topics().find((t) => t.conceptId === conceptId) || null;
  }

  function topicByChapter(chapterId) {
    return topics().find((t) => t.chapterId === chapterId) || null;
  }

  function groups() { return (packet && packet.groups) || []; }

  function shortTitle(t) {
    const map = {
      "concept.ind.history.harappa": "Indus Valley Civilisation",
      "concept.history.vedic": "Early & Later Vedic Age",
      "concept.geography.earth": "Earth, Solar System & Map Basics",
      "concept.geography.interior": "Earth's Interior, Rocks & Tectonics",
      "concept.society.family": "Indian Society — Family, Marriage & Kinship",
      "concept.reasoning.numbers": "Number System & Basic Operations",
      "concept.reasoning.series": "Series & Odd-One-Out",
      "concept.ap-history.prehistory": "Prehistoric Andhra Pradesh",
      "concept.ind.const.framing": "Constitution Making & Preamble",
      "concept.polity.nature": "Nature & Salient Features",
      "concept.economy.income": "National Income",
      "concept.science.policy": "Science & Technology Policies and Missions",
    };
    return map[t.conceptId] || t.title;
  }

  function learnerStatus(t, helpers) {
    /* helpers: { chapter(id), progressGet, isUnderstood } */
    if (!t.playable || !t.chapterId) return "NOT_READY";
    const ch = helpers.chapter(t.chapterId);
    const prereqFail = (t.prerequisites || []).some((pid) => {
      const p = topic(pid);
      return p && learnerStatus(p, helpers) !== "COMPLETED";
    });
    if (prereqFail) return "LOCKED";
    const sections = (ch && Array.isArray(ch.sections)) ? ch.sections.filter((s) => s && s.id) : [];
    if (!sections.length) return "NOT_STARTED";
    const done = sections.filter((s) => helpers.isUnderstood(s.id)).length;
    if (done >= sections.length) return "COMPLETED";
    const viewed = helpers.progressGet().viewed || {};
    const anyView = sections.some((s) => viewed[s.id]);
    if (done > 0 || anyView) return "IN_PROGRESS";
    return "NOT_STARTED";
  }

  function firstEligible(helpers) {
    const ordered = [];
    (groups() || []).forEach((g) => (g.conceptIds || []).forEach((id) => {
      const t = topic(id);
      if (t) ordered.push(t);
    }));
    const list = ordered.length ? ordered : topics();
    const open = list.find((t) => {
      const st = learnerStatus(t, helpers);
      return st === "IN_PROGRESS" || st === "NOT_STARTED";
    });
    return open || list.find((t) => learnerStatus(t, helpers) === "LOCKED") || list[0] || null;
  }

  function packetStats(helpers) {
    const list = topics();
    let completed = 0, inProgress = 0, notReady = 0, notStarted = 0, locked = 0;
    list.forEach((t) => {
      const st = learnerStatus(t, helpers);
      if (st === "COMPLETED") completed++;
      else if (st === "IN_PROGRESS") inProgress++;
      else if (st === "NOT_READY") notReady++;
      else if (st === "LOCKED") locked++;
      else notStarted++;
    });
    const known = list.length;
    const pct = known ? Math.round((completed / known) * 100) : 0;
    return { total: known, completed, inProgress, notReady, notStarted, locked, pct };
  }

  function coursesFromRegistry(list) {
    const groups = Object.create(null);
    const order = ["Polity", "History", "Geography", "Economy", "Indian Society", "Mental Ability", "Science & Technology"];
    (list || []).forEach((ch) => {
      let label = ch.course || "Course";
      const s = String(label).toLowerCase();
      if (/polit/.test(s)) label = "Polity";
      else if (/ap-history|history|vedic|harappa/.test(s)) label = "History";
      else if (/geo/.test(s)) label = "Geography";
      else if (/econ/.test(s)) label = "Economy";
      else if (/society/.test(s)) label = "Indian Society";
      else if (/mental|reason|number|series/.test(s)) label = "Mental Ability";
      else if (/science/.test(s)) label = "Science & Technology";
      if (!groups[label]) groups[label] = [];
      if (!groups[label].some((x) => x.id === ch.id)) groups[label].push(ch);
    });
    const keys = order.filter((k) => groups[k] && groups[k].length);
    Object.keys(groups).forEach((k) => { if (keys.indexOf(k) < 0) keys.push(k); });
    return keys.map((label) => ({ label, chapters: groups[label] }));
  }

  return {
    PACKET_URL, load, ready, topics, topic, topicByChapter, groups, shortTitle,
    learnerStatus, firstEligible, packetStats, coursesFromRegistry,
  };
})();
